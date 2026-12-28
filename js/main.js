// Portfolio wall: shared state, input, accessibility layer, panel, motion levels.
// The renderer only reads `state`; everything here writes it.

import { motion, onMotion } from './motion.js';
import { Wall, K_BASE, K_MAX, TILT_MAX } from './renderer.js';
import { morph, stopMorph } from './morph.js';

// ---------- wall layout (ids of <article>s) ----------
// Each row of the wall runs through this whole list, and every row down starts ROW_STEP further
// along. With 15 projects and a step of 4, a project repeats in its own row or column only after
// 15 tiles, and its nearest copy is about 4 tiles away. If the number of projects changes, pick
// a step that shares no factor with it.
const ROW_STEP = 4;
const WALL_ORDER = [
    'stonkhub', 'ken-ryu', 'dj-toolkit', 'elevare-tools', 'movie-reel-ai',
    'hal-hargrave', 'tenteam', 'google-business-scraper', 'poverty-pirate', 'plant-incrementor',
    'imagegpt', 'train-tycoon', 'remotion-ad-generator', 'ipad-dashboard', 'prepswift',
];

const root = document.documentElement;
const PAGE_TITLE = document.title; // restored when a project's pop-up closes
const $ = (s) => document.querySelector(s);
const els = {
    canvas: $('.wall-canvas'),
    buttons: $('#wall-buttons'),
    chip: $('.wall-chip'),
    chipFocus: $('.chip-focus'),
    list: $('#list'),
    panel: $('#panel'),
    panelBody: $('.panel-body'),
    panelFace: $('.panel-face'),
    panelStatus: $('.panel-status'),
    steps: document.querySelectorAll('.step'),
    stepCount: $('.step-count'),
};

const tiles = WALL_ORDER.map((id, index) => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing <article id="${id}">`);
    return {
        id, el, index,
        label: el.querySelector('h3').textContent.replace(/\s+/g, ' ').trim(),
    };
});
const byId = new Map(tiles.map((t) => [t.id, t]));

// ---------- shared state ----------
const state = {
    offset: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 }, // px per ms
    target: null,
    k: K_BASE, kTarget: K_BASE,
    tilt: { x: 0, y: 0 }, tiltTarget: { x: 0, y: 0 },
    dim: 1, dimTarget: 1,
    focusCell: null, focusVisible: false, focusedIndex: 0,
    hoverCell: null, hover: 0, // hover eases 0 → 1 when a new tile is under the mouse
    lifted: null, // the cell whose pop-up is open: it leaves an empty slot in the wall
    reduced: false,
    dragging: false,
    view: 'wall',
};

// ---------- drag feel ----------
const GLIDE_MS = { mouse: 325, touch: 480 }; // how long a throw takes to slow down
const MAX_THROW = 4;                         // px per ms, so a hard flick can't lose your place
const SLOP = { mouse: 6, touch: 10 };        // px a press may wander and still count as a click
const feel = (e) => (e.pointerType === 'mouse' ? 'mouse' : 'touch');
let glide = GLIDE_MS.mouse;

let wall = null;
let raf = 0, last = 0; // the wall draws only while something changes, then the loop stops
function invalidate() {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
}

// ---------- motion preference ----------
function applyMotion() {
    state.reduced = motion.reduced;
    if (state.reduced) {
        state.velocity.x = state.velocity.y = 0;
        state.tiltTarget.x = state.tiltTarget.y = 0;
    }
    invalidate();
}
onMotion(applyMotion);

// ---------- view (wall / list) ----------
function setView(view, { focus = false } = {}) {
    if (view === 'wall' && (wall ? wall.lost : !startWall())) view = 'list';
    state.view = view;
    root.dataset.view = view;
    document.querySelectorAll('[data-view]').forEach((b) => {
        if (b.matches('button')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    });
    if (view === 'list' && focus) els.list.focus();
    if (view === 'wall') invalidate();
}
document.querySelectorAll('button[data-view]').forEach((b) =>
    b.addEventListener('click', () => setView(b.dataset.view, { focus: b.dataset.view === 'list' })));
$('[data-action="show-list"]').addEventListener('click', (e) => {
    e.preventDefault();
    setView('list', { focus: true });
});

// ---------- list view: extra screenshots fold away behind "View more" ----------
// Built here rather than in the HTML, so without JavaScript every screenshot is simply visible.
function buildMore() {
    for (const { el, id, label } of tiles) {
        const gallery = el.querySelector('.gallery');
        if (!gallery) continue;
        const lead = el.querySelector('.gallery-lead');

        const more = document.createElement('div');
        more.className = 'more';
        more.id = `more-${id}`;
        more.inert = true; // folded: skipped by Tab and screen readers
        more.innerHTML = '<div class="more-inner"></div>';
        gallery.before(more);
        more.firstChild.append(...[lead, gallery].filter(Boolean));

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'more-btn';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-controls', more.id);
        btn.innerHTML = '<span class="more-label">View more</span><span class="sr-only"></span>'
            + '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 9l7 7 7-7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
        btn.children[1].textContent = ` of ${label}`;

        // the button shares a row with the links, or with the tools when there are no links
        const bar = document.createElement('div');
        bar.className = 'entry-bar';
        const partner = el.querySelector('.entry-links') || el.querySelector('.tags');
        partner.before(bar);
        bar.append(partner, btn);

        // fetch the pictures as the pointer arrives, so they are there when the drawer opens
        const preload = () => gallery.querySelectorAll('img').forEach((img) => { img.loading = 'eager'; });
        btn.addEventListener('pointerenter', preload, { once: true });
        btn.addEventListener('focus', preload, { once: true });
        btn.addEventListener('click', () => {
            preload();
            const open = btn.getAttribute('aria-expanded') !== 'true';
            btn.setAttribute('aria-expanded', String(open));
            btn.firstChild.textContent = open ? 'View less' : 'View more';
            more.classList.toggle('is-open', open);
            more.inert = !open;
        });
    }
}

// ---------- accessibility layer: one real button per unique tile ----------
const buttons = [];
let pendingCell = null; // set by arrow keys so focus moves to the *adjacent* copy

function buildButtons() {
    // DOM (reading) order for screen readers; arrow keys move spatially.
    const logical = [...tiles].sort((a, b) =>
        a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    state.focusedIndex = logical[0].index;

    for (const t of logical) {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = t.label;
        const kicker = t.el.dataset.kicker;
        if (kicker) b.setAttribute('aria-label', `${t.label}, ${kicker}`);
        b.tabIndex = t.index === state.focusedIndex ? 0 : -1;
        b.addEventListener('focus', () => onButtonFocus(t, b));
        b.addEventListener('blur', onButtonBlur);
        b.addEventListener('click', () => openTile(t.index, { cell: state.focusCell }));
        b.addEventListener('keydown', onButtonKey);
        buttons[t.index] = b;
        li.append(b);
        els.buttons.append(li);
    }
}

function rove(index) {
    buttons[state.focusedIndex].tabIndex = -1;
    state.focusedIndex = index;
    buttons[index].tabIndex = 0;
}

function onButtonFocus(t, b) {
    state.focusVisible = b.matches(':focus-visible');
    const cell = pendingCell || wall.nearestCell(t.index, state.offset);
    pendingCell = null;
    state.focusCell = cell;
    rove(t.index);
    if (state.focusVisible) {
        panTo(cell);
        els.chipFocus.textContent = `${t.label} · Enter to open`;
        els.chip.classList.add('has-focus');
    }
    invalidate();
}

function onButtonBlur() {
    state.focusVisible = false;
    els.chip.classList.remove('has-focus');
    invalidate();
}

function onButtonKey(e) {
    const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!step || !state.focusCell) return;
    e.preventDefault();
    const next = { cx: state.focusCell.cx + step[0], cy: state.focusCell.cy + step[1] };
    pendingCell = next;
    buttons[wall.indexAt(next.cx, next.cy)].focus();
    // same tile repeated next door? focus() won't fire again, so update directly
    if (pendingCell) onButtonFocus(tiles[wall.indexAt(next.cx, next.cy)], document.activeElement);
}

// ---------- camera ----------
function panTo(cell) {
    const c = wall.cellCenter(cell.cx, cell.cy);
    state.target = { x: -c.x, y: -c.y };
    state.velocity.x = state.velocity.y = 0;
    if (state.reduced) { state.offset = { ...state.target }; state.target = null; }
    invalidate();
}

// ---------- pointer + wheel ----------
let drag = null;

function onPointerDown(e) {
    if (e.button !== 0 || !e.isPrimary) return; // a second finger is a pinch, not a drag
    els.canvas.setPointerCapture(e.pointerId);
    // touching a wall that is still gliding stops it, and doesn't open the tile underneath
    const caught = feel(e) === 'touch' && Math.hypot(state.velocity.x, state.velocity.y) > 0.15;
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false, caught }; // event time: a busy phone handles events late
    state.dragging = true;
    state.target = null;
    state.velocity.x = state.velocity.y = 0;
    hideHint();
}

function onPointerMove(e) {
    if (drag && e.pointerId === drag.id) {
        const now = e.timeStamp;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        const dt = Math.max(now - drag.t, 1);
        state.offset.x += dx;
        state.offset.y += dy;
        // smoothed release velocity: by time, so 60 Hz and 120 Hz screens throw the same
        const a = ease(dt, 32);
        state.velocity.x += (dx / dt - state.velocity.x) * a;
        state.velocity.y += (dy / dt - state.velocity.y) * a;
        drag.x = e.clientX; drag.y = e.clientY; drag.t = now;
        if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > SLOP[feel(e)]) {
            drag.moved = true;
            els.canvas.classList.add('is-dragging');
            state.hoverCell = null;
        }
        invalidate();
        return;
    }
    if (e.pointerType === 'mouse') {
        const hit = wall.pick(e.clientX, e.clientY, state);
        const same = hit && state.hoverCell && hit.cx === state.hoverCell.cx && hit.cy === state.hoverCell.cy;
        if (!same) { state.hoverCell = hit; state.hover = 0; invalidate(); }
        els.canvas.classList.toggle('is-over-tile', !!hit);
        if (!state.reduced) {
            const L = wall.layout;
            state.tiltTarget.x = ((e.clientX - L.w / 2) / (L.w / 2)) * L.w * TILT_MAX;
            state.tiltTarget.y = ((e.clientY - L.h / 2) / (L.h / 2)) * L.w * TILT_MAX * 0.6;
            invalidate();
        }
    }
}

function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const wasClick = !drag.moved && !drag.caught;
    const idle = e.timeStamp - drag.t > 80; // finger stopped before lifting
    drag = null;
    state.dragging = false;
    els.canvas.classList.remove('is-dragging');
    glide = GLIDE_MS[feel(e)];
    const over = Math.hypot(state.velocity.x, state.velocity.y) / MAX_THROW;
    if (over > 1) { state.velocity.x /= over; state.velocity.y /= over; }
    if (idle || state.reduced) state.velocity.x = state.velocity.y = 0;
    if (wasClick) {
        state.velocity.x = state.velocity.y = 0;
        const hit = wall.pick(e.clientX, e.clientY, state);
        if (hit) openTile(hit.index, { cell: hit });
    }
    invalidate();
}

function onPointerCancel(e) {
    if (e.pointerId !== drag?.id) return;
    drag = null;
    state.dragging = false;
    state.velocity.x = state.velocity.y = 0;
    els.canvas.classList.remove('is-dragging');
}

function onPointerLeave() {
    state.hoverCell = null;
    state.tiltTarget.x = state.tiltTarget.y = 0;
    els.canvas.classList.remove('is-over-tile');
    invalidate();
}

function onWheel(e) {
    if (e.ctrlKey) return; // pinch-zoom gesture: leave it to the browser
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    let dx = e.deltaX * unit, dy = e.deltaY * unit;
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    state.offset.x -= dx;
    state.offset.y -= dy;
    state.target = null;
    state.velocity.x = state.velocity.y = 0;
    hideHint();
    invalidate();
}

function hideHint() {
    els.chip.classList.add('hint-done');
}

// ---------- panel ----------
let pushedHash = false;
let closingFromHistory = false;
let closing = false; // shrinking back into its tile
let openIndex = null;

const canMorph = () => wall && state.view === 'wall' && !state.reduced;
const mainPicture = () => els.panelBody.querySelector('.hero, .hero-video');

function openTile(index, { cell = null, fromHistory = false, morphing = true } = {}) {
    if (els.panel.open) { swapTile(index, { cell }); return; } // a link inside a pop-up, or Back / Forward
    const c = cell || wall?.nearestCell(index, state.offset);

    // where the tile is on screen, before the wall starts moving
    const grow = morphing && c && canMorph();
    const quad = grow && wall.corners(c, state);
    if (grow) {
        const h = state.hoverCell, over = h && h.cx === c.cx && h.cy === c.cy;
        wall.copyFace(index, els.panelFace, over ? 0.03 * state.hover : 0);
    }

    showTile(index, c);
    if (c && !state.reduced && state.view === 'wall') panTo(c);
    els.panel.classList.remove('animate-in', 'is-morphing', 'is-closing');
    els.panel.showModal();
    els.panel.scrollTop = 0;
    if (grow) {
        els.panel.classList.add('is-morphing');
        morph({ panel: els.panel, face: els.panelFace, quad, media: mainPicture(), open: true }).then((done) => {
            if (!done) return;
            stopMorph();
            els.panel.classList.remove('is-morphing');
        });
    } else els.panel.classList.add('animate-in');
    els.panel.querySelector('.panel-close').focus();

    if (!fromHistory && location.hash !== `#${tiles[index].id}`) {
        history.pushState({ tile: tiles[index].id }, '', `#${tiles[index].id}`);
        pushedHash = true;
    }
}

// Everything that changes with the project, whether the panel is opening or already open.
function showTile(index, cell) {
    const t = tiles[index];
    openIndex = index;
    if (wall && cell) {
        state.focusCell = cell;
        rove(index);
        state.lifted = canMorph() ? cell : null;
    }
    state.hoverCell = null;
    state.dimTarget = 0.35;
    fillPanel(t.el);
    for (const b of els.steps) {
        const { el, label } = tiles[neighbour(+b.dataset.step).index];
        b.querySelector('.step-name').textContent = el.dataset.short || label; // data-short: a long name, cut to fit the button
    }
    const order = panelOrder();
    els.stepCount.textContent = `${order.indexOf(index) + 1} / ${order.length}`;
    document.title = `${t.label} | Aiden Perez`;
    invalidate();
}

// ---------- previous / next ----------
// On the wall that is the tile to the left or right, so the wall moves over by one tile behind the
// panel. In the list it is the card above or below.
const wallOrder = tiles.map((t) => t.index);
const listOrder = [...tiles].sort((a, b) =>
    a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1).map((t) => t.index);
const panelOrder = () => (state.view === 'wall' ? wallOrder : listOrder);

function neighbour(step) {
    if (state.view === 'wall' && wall && state.focusCell) {
        const cell = { cx: state.focusCell.cx + step, cy: state.focusCell.cy };
        return { cell, index: wall.indexAt(cell.cx, cell.cy) };
    }
    const order = panelOrder(), n = order.length;
    return { cell: null, index: order[(order.indexOf(openIndex) + step + n) % n] };
}

function stepTile(step) {
    if (closing || !els.panel.open) return;
    const { index, cell } = neighbour(step);
    swapTile(index, { cell, step });
    // same history entry: Back leaves the pop-up instead of walking through every project seen
    history.replaceState({ tile: tiles[index].id }, '', `#${tiles[index].id}`);
}

function swapTile(index, { cell = null, step = 0 } = {}) {
    stopMorph(); // still growing, or on its way back to the wall
    closing = false;
    els.panel.classList.remove('animate-in', 'is-morphing', 'is-closing');
    const c = cell || wall?.nearestCell(index, state.offset);
    showTile(index, c);
    if (c && state.view === 'wall') panTo(c);
    els.panel.scrollTop = 0;
    els.panelStatus.textContent = `${tiles[index].label}, ${els.stepCount.textContent.replace('/', 'of')}`;
    els.panelBody.getAnimations().forEach((a) => a.cancel());
    els.panelBody.animate(
        state.reduced ? [{ opacity: 0 }, { opacity: 1 }]
            : [{ opacity: 0, transform: `translateX(${step * 36}px)` }, { opacity: 1, transform: 'none' }],
        { duration: state.reduced ? 160 : 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}
els.steps.forEach((b) => b.addEventListener('click', () => stepTile(+b.dataset.step)));
addEventListener('keydown', (e) => {
    if (!els.panel.open) return;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    stepTile(step);
});

// ---------- closing ----------
function closePanel() {
    if (!els.panel.open || closing) return;
    if (!canMorph() || !state.lifted) { els.panel.close(); return; }
    closing = true;
    state.dimTarget = 1;
    invalidate();
    els.panel.classList.remove('animate-in');
    els.panel.classList.add('is-morphing', 'is-closing');
    wall.copyFace(openIndex, els.panelFace);
    // aim for where the tile will be once the wall has settled
    const quad = wall.corners(state.lifted, { ...state, offset: state.target || state.offset });
    morph({ panel: els.panel, face: els.panelFace, quad, media: mainPicture(), open: false })
        .then((done) => { if (done) els.panel.close(); });
}

function fillPanel(el) {
    // one layout per kind of project (see "Panel layouts" in wall.css)
    els.panel.dataset.kind = el.dataset.video ? 'video' : el.querySelector('.gallery') ? 'gallery' : 'image';
    els.panel.style.setProperty('--ratio', el.dataset.ratio || '16 / 9');
    const clone = el.cloneNode(true);
    clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    // the pop-up always shows everything: undo the list view's "View more" wrappers
    clone.querySelector('.more-btn')?.remove();
    clone.querySelectorAll('.entry-bar, .more-inner, .more').forEach((n) => n.replaceWith(...n.childNodes));
    const h3 = clone.querySelector('h3');
    const h2 = document.createElement('h2');
    h2.id = 'panel-title';
    h2.innerHTML = h3.innerHTML;
    h3.replaceWith(h2);

    // pictures are bigger here than in the list
    clone.querySelectorAll('.shot img[srcset]').forEach((img) => { img.sizes = '(max-width: 760px) 92vw, 690px'; });
    clone.querySelectorAll('.hero img').forEach((img) => { img.sizes = '(max-width: 760px) 92vw, 1050px'; img.loading = 'eager'; });

    // the main picture goes under the title: a demo video, or data-image. Projects with their own
    // <a class="hero"> or a screenshot gallery have neither.
    if (el.dataset.video) {
        const f = document.createElement('iframe');
        f.className = 'hero-video';
        f.src = `https://www.youtube-nocookie.com/embed/${el.dataset.video}`;
        f.title = `${h2.textContent} demo video`;
        f.allow = 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        f.allowFullscreen = true;
        f.loading = 'lazy';
        h2.after(f);
    } else if (el.dataset.image) {
        const a = document.createElement('a');
        a.className = 'hero';
        a.href = el.dataset.image;
        a.target = '_blank';
        a.rel = 'noopener';
        a.setAttribute('aria-label', `Open the ${h2.textContent} screenshot full size`);
        const img = document.createElement('img');
        img.src = el.dataset.image;
        img.alt = '';
        img.style.aspectRatio = el.dataset.ratio; // holds its place while it loads
        a.append(img);
        h2.after(a);
    }

    // description on the left, the tools as a ruled "Built With" list on the right
    const tags = clone.querySelector('.tags');
    const text = [...clone.children].filter((n) => n.matches('p:not([class])'));
    if (tags && text.length) {
        const about = document.createElement('div');
        about.className = 'about';
        about.innerHTML = '<div class="about-text"></div><div class="tools"><h3>Built With</h3></div>';
        text[0].before(about);
        about.firstChild.append(...text);
        about.lastChild.append(tags);
    }
    els.panelBody.replaceChildren(...clone.childNodes);
}

els.panel.querySelector('.panel-close').addEventListener('click', closePanel);
els.panel.addEventListener('click', (e) => { if (e.target === els.panel) closePanel(); }); // backdrop
els.panel.addEventListener('cancel', (e) => { e.preventDefault(); closePanel(); }); // Esc
els.panel.addEventListener('close', () => {
    const index = openIndex;
    openIndex = null;
    closing = false;
    stopMorph();
    els.panel.classList.remove('animate-in', 'is-morphing', 'is-closing');
    els.panelStatus.textContent = '';
    state.lifted = null;
    state.dimTarget = 1;
    els.panelBody.querySelector('iframe')?.remove(); // stops video
    document.title = PAGE_TITLE;
    if (index != null && state.view === 'wall' && wall) buttons[index].focus({ preventScroll: true });
    if (closingFromHistory) closingFromHistory = false;
    else if (pushedHash) history.back();
    else if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    pushedHash = false;
    invalidate();
});

addEventListener('popstate', () => {
    const t = byId.get(location.hash.slice(1));
    if (t) {
        pushedHash = false;
        openTile(t.index, { fromHistory: true });
    } else if (els.panel.open) {
        closingFromHistory = true;
        pushedHash = false;
        closePanel();
    }
});

// Following a #link makes the browser drop the focus after the pop-up took it: take it back.
const refocus = () => {
    if (els.panel.open && !els.panel.contains(document.activeElement)) els.panel.querySelector('.panel-close').focus();
};
addEventListener('hashchange', refocus);
addEventListener('load', () => setTimeout(refocus));

// ---------- frame loop (draws only when something changed) ----------
const ease = (dt, ms) => 1 - Math.exp(-dt / ms);

function frame(now) {
    raf = 0;
    if (state.view !== 'wall' || !wall || wall.lost) return;
    const dt = Math.max(0, Math.min(now - last, 50));
    last = now;
    let active = false;

    const v = state.velocity;
    const speed = Math.hypot(v.x, v.y);

    if (!state.dragging && !state.reduced && speed > 0.005) {
        state.offset.x += v.x * dt;
        state.offset.y += v.y * dt;
        const decay = Math.exp(-dt / glide);
        v.x *= decay; v.y *= decay;
        active = true;
    } else if (!state.dragging) {
        v.x = v.y = 0;
    }

    if (state.target) {
        const a = state.reduced ? 1 : ease(dt, 110);
        state.offset.x += (state.target.x - state.offset.x) * a;
        state.offset.y += (state.target.y - state.offset.y) * a;
        if (Math.hypot(state.target.x - state.offset.x, state.target.y - state.offset.y) < 0.3) {
            state.offset = { ...state.target };
            state.target = null;
        }
        active = true;
    }

    state.kTarget = state.reduced ? K_BASE : Math.min(K_BASE + speed * 0.18, K_MAX);
    active = approach('k', 'kTarget', state.reduced ? 1 : ease(dt, 180), 1e-4) || active;
    active = approach2(state.tilt, state.tiltTarget, state.reduced ? 1 : ease(dt, 220)) || active;
    if (state.hoverCell && state.hover < 1) {
        state.hover = state.reduced ? 1 : Math.min(1, state.hover + dt / 180);
        active = true;
    }
    active = approach('dim', 'dimTarget', ease(dt, 60), 1e-3) || active;

    active = wall.fadeIn(now, state) || active;

    wall.draw(state);
    if (active && !raf) raf = requestAnimationFrame(frame);
}

function approach(key, targetKey, a, eps) {
    const d = state[targetKey] - state[key];
    if (Math.abs(d) < eps) { state[key] = state[targetKey]; return false; }
    state[key] += d * a;
    return true;
}
function approach2(v, t, a) {
    const dx = t.x - v.x, dy = t.y - v.y;
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) { v.x = t.x; v.y = t.y; return false; }
    v.x += dx * a; v.y += dy * a;
    return true;
}

let resizing = 0;
function onResize() {
    resizing ||= requestAnimationFrame(() => {
        resizing = 0;
        wall.resize(state);
        invalidate();
    });
}

// The GPU was taken away. It normally comes back by itself within a moment; if it doesn't, show the list.
function onLost() {
    const check = () => {
        if (!wall.lost || state.view !== 'wall') return;
        if (document.hidden) { document.addEventListener('visibilitychange', () => setTimeout(check, 3000), { once: true }); return; }
        setView('list');
    };
    setTimeout(check, 3000);
}

// ---------- boot ----------
// Made the first time the wall is shown, so a visit to the list never loads its pictures.
let wallFailed = false;
function startWall() {
    if (wallFailed) return false;
    try {
        wall = new Wall(els.canvas, { entries: tiles.map((t) => t.el), step: ROW_STEP, onChange: invalidate, onLost });
        wall.resize(state);
    } catch (err) {
        console.warn('Wall unavailable, showing list view:', err);
        wall = null;
        wallFailed = true;
        root.classList.add('no-wall');
        return false;
    }
    buildButtons();
    // start centred on the first project in the list
    const c = wall.cellCenter(0, 0);
    state.offset = { x: -c.x, y: -c.y };

    els.canvas.addEventListener('pointerdown', onPointerDown);
    els.canvas.addEventListener('pointermove', onPointerMove);
    els.canvas.addEventListener('pointerup', onPointerUp);
    els.canvas.addEventListener('pointercancel', onPointerCancel);
    els.canvas.addEventListener('pointerleave', onPointerLeave);
    els.canvas.addEventListener('wheel', onWheel, { passive: false });
    addEventListener('resize', onResize);
    return true;
}

if (matchMedia('(pointer: coarse)').matches) $('.chip-hint').textContent = 'Drag to explore · Tap a project';
applyMotion();
buildMore();
const hash = location.hash.slice(1);
setView(hash === 'list' ? 'list' : 'wall');
if (byId.has(hash)) openTile(byId.get(hash).index, { fromHistory: true, morphing: false });
