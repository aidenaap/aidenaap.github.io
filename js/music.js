// Music page: the sleeve fades in, the record slides out, and every track is printed on the record a
// quarter turn apart. Scrolling one step turns the record to the next track. While a track plays,
// the grooves and label also spin at 33⅓ rpm (the text and player stay put).

import { motion, onMotion } from './motion.js';

const root = document.documentElement;
root.classList.add('music-snap');

// ---------- intro: waits for the resurfacer reveal, if we arrived with one ----------
const stage = document.querySelector('.stage');
function intro() {
    if (motion.reduced) { settled(); stage.classList.add('is-shown', 'is-out', 'is-ready'); return; }
    requestAnimationFrame(() => {
        stage.classList.add('is-shown');
        setTimeout(() => stage.classList.add('is-out'), 550);
        setTimeout(() => { stage.classList.add('is-ready'); settled(); }, 1350); // text appears as the record settles
    });
}

// ---------- tracks ----------
const TURN = 90; // degrees between tracks; positive turns clockwise, like a real record
const tracks = [...document.querySelectorAll('.track')];
const faces = document.querySelector('.faces');
const titleOf = (t) => t.querySelector('h2').textContent.trim();
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);

// The stage is fixed; these empty steps behind it give the page one snap point per track.
const steps = el('div');
steps.setAttribute('aria-hidden', 'true');
steps.append(...tracks.map(() => el('div', { className: 'step' })));
document.querySelector('.music').append(steps);

// covers on the sleeve, and the same art blurred as the light in the room
const cover = (t) => {
    const img = el('img', { src: t.dataset.cover, alt: '' });
    img.style.objectPosition = t.dataset.focus || '50% 50%';
    return img;
};
const covers = tracks.map(cover);
// Blurred once, small, then stretched: a live CSS blur that size is redone on every frame of a cross-fade.
const glows = covers.map((img, i) => {
    const c = el('canvas', { width: 64, height: 64 });
    img.decode().then(() => {
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const [fx, fy] = (tracks[i].dataset.focus || '50% 50%').split(' ').map((v) => parseFloat(v) / 100);
        const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(w / innerWidth, h / innerHeight);
        const sw = innerWidth * k, sh = innerHeight * k; // the part "object-fit: cover" would show
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, (w - sw) * fx, (h - sh) * fy, sw, sh, 0, 0, 64, 64);
        const d = ctx.getImageData(0, 0, 64, 64);
        blur(d.data, 64, 1, 2);
        blur(d.data, 1, 64, 4);
        ctx.putImageData(d, 0, 0);
    }).catch(() => { /* no cover, no glow */ });
    return c;
});
function blur(px, step, line, r) { // three box blurs ≈ one gaussian; `step` walks along, `line` across
    const row = new Float32Array(64);
    for (let pass = 0; pass < 3; pass++) for (let n = 0; n < 64; n++) for (let ch = 0; ch < 3; ch++) {
        const at = (i) => (n * line + i * step) * 4 + ch;
        for (let i = 0; i < 64; i++) {
            let sum = 0;
            for (let j = -r; j <= r; j++) sum += px[at(Math.max(0, Math.min(63, i + j)))];
            row[i] = sum / (2 * r + 1);
        }
        for (let i = 0; i < 64; i++) px[at(i)] = row[i];
    }
}
document.querySelector('.covers').append(...covers);
document.querySelector('.glow').append(...glows);

// printed paper label for each track
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const labels = tracks.map((t, i) => {
    const color = t.dataset.color || '#F8B500';
    const side = String.fromCharCode(65 + (i % 26));
    const box = el('div');
    box.innerHTML = `<svg viewBox="0 0 200 200">
        <defs><path id="arc${i}" d="M14 100 a86 86 0 0 0 172 0"/><clipPath id="top${i}"><rect width="200" height="84"/></clipPath></defs>
        <circle cx="100" cy="100" r="100" fill="#EFE9DB"/>
        <circle cx="100" cy="100" r="100" fill="${esc(color)}" clip-path="url(#top${i})"/>
        <circle cx="100" cy="100" r="97" fill="none" stroke="#14202A" stroke-opacity=".28"/>
        <circle cx="100" cy="100" r="30" fill="none" stroke="#14202A" stroke-opacity=".16"/>
        <text x="100" y="62" text-anchor="middle" font-size="33" font-weight="900" letter-spacing="-1">SPICY</text>
        <text x="42" y="107" text-anchor="middle" font-size="9.5" font-weight="700">SIDE ${side}</text>
        <text x="158" y="107" text-anchor="middle" font-size="9.5" font-weight="700">33⅓ RPM</text>
        <text x="100" y="140" text-anchor="middle" font-size="11" font-weight="800">${esc(titleOf(t))}</text>
        <text font-size="6.8" font-weight="600" letter-spacing=".6"><textPath href="#arc${i}" startOffset="50%" text-anchor="middle">SOUNDCLOUD.COM/SPICY_PEREZ</textPath></text>
        <circle cx="100" cy="100" r="5.4" fill="#0C0D0F"/><circle cx="100" cy="100" r="6.4" fill="none" stroke="#14202A" stroke-opacity=".35"/>
    </svg>`;
    box.style.cssText = 'position:absolute;inset:0';
    document.querySelector('.labels').append(box);
    return box;
});

// little cover buttons
const picks = tracks.map((t, i) => {
    const a = el('a', { href: `#${t.id}` });
    a.setAttribute('aria-label', `Track ${i + 1}: ${titleOf(t)}`);
    a.append(cover(t));
    a.addEventListener('click', (e) => { e.preventDefault(); goTo(i); });
    const li = el('li');
    li.append(a);
    document.querySelector('.track-picks ol').append(li);
    return a;
});

// ---------- players ----------
// Our own play button and progress bar drive SoundCloud's widget, which sits invisibly behind them.
let playing = 0; // how many tracks are playing: the record spins while this is above 0
let scApi = null;
function loadScApi() {
    scApi ??= new Promise((resolve) => {
        const s = el('script', { src: 'https://w.soundcloud.com/player/api.js' });
        s.onload = () => resolve(window.SC);
        s.onerror = () => resolve(null);
        document.head.append(s);
    });
    return scApi;
}
const clock = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s / 60) % 60;
    return (h ? `${h}:${String(m).padStart(2, '0')}` : m) + `:${String(s % 60).padStart(2, '0')}`;
};
const players = tracks.map((t) => {
    const url = t.dataset.sc;
    const name = titleOf(t);
    t.style.setProperty('--track-color', t.dataset.color || 'var(--accent)');

    const info = el('div', { className: 'track-info' });
    info.append(...t.childNodes);
    const box = el('div', { className: 'player' });
    box.innerHTML = `<button type="button" class="play"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M7 4.2v15.6a1 1 0 0 0 1.5.86l13-7.8a1 1 0 0 0 0-1.72l-13-7.8A1 1 0 0 0 7 4.2z" fill="currentColor"/><path class="i-pause" d="M6 4h4.4v16H6zM13.6 4H18v16h-4.4z" fill="currentColor"/></svg></button>
        <div><input class="seek" type="range" min="0" max="1000" value="0" disabled /><div class="times"><span>0:00</span><span></span></div></div>`;
    const link = el('a', { className: 'sc-open', href: url, target: '_blank', rel: 'noopener noreferrer' });
    link.innerHTML = '<svg class="ico" viewBox="0 0 640 512" aria-hidden="true"><use href="../images/icons.svg#soundcloud"/></svg> Open on SoundCloud';
    info.append(box, link);
    t.append(info);

    const btn = box.querySelector('.play');
    const seek = box.querySelector('.seek');
    const [now, total] = box.querySelectorAll('.times span');
    let w = null, ready = false, on = false, wanted = false, dragging = false, length = 0, giveUp = 0;

    const say = () => btn.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${name}`);
    const show = (ms) => {
        now.textContent = clock(ms);
        const f = length ? Math.min(1, ms / length) : 0;
        if (!dragging) seek.value = Math.round(f * 1000);
        seek.style.setProperty('--p', `${(seek.value / 10).toFixed(1)}%`);
        seek.setAttribute('aria-valuetext', `${clock(ms)} of ${clock(length)}`);
    };
    const setOn = (v) => {
        clearTimeout(giveUp);
        box.classList.remove('is-loading');
        if (v === on) return;
        on = v;
        playing += v ? 1 : -1;
        box.classList.toggle('is-playing', v);
        say();
        kick();
    };
    const start = () => {
        box.classList.add('is-loading');
        w.play();
        clearTimeout(giveUp); // some browsers only allow sound from a tap inside SoundCloud's own player: show it
        giveUp = setTimeout(() => { if (!on) { box.classList.remove('is-loading'); box.classList.add('use-embed'); } }, 4000);
    };
    say();
    seek.setAttribute('aria-label', `Position in ${name}`);
    btn.addEventListener('click', async () => {
        if (on) { w.pause(); return; }
        if (ready) { start(); return; }
        wanted = true;
        box.classList.add('is-loading');
        mount();
        if (!(await loadScApi())?.Widget) { box.classList.remove('is-loading'); location.href = url; } // SoundCloud's script is blocked: go there instead
    });
    seek.addEventListener('input', () => { dragging = true; show((seek.value / 1000) * length); });
    seek.addEventListener('change', () => { dragging = false; w?.seekTo((seek.value / 1000) * length); });

    let mounted = false;
    async function mount() {
        if (mounted || !url) return;
        mounted = true;
        const SC = await loadScApi(); // before the iframe exists, or its "ready" message can be missed
        if (!SC?.Widget) return;
        const f = el('iframe', { className: 'sc-frame', title: `${name} on SoundCloud`, allow: 'autoplay; encrypted-media', tabIndex: -1 });
        f.src = 'https://w.soundcloud.com/player/?' + new URLSearchParams({
            url, color: '#f8b500', auto_play: 'false', hide_related: 'true', show_comments: 'false',
            show_user: 'true', show_reposts: 'false', show_teaser: 'false', visual: 'false',
        });
        box.append(f);
        w = SC.Widget(f);
        const E = SC.Widget.Events;
        w.bind(E.READY, () => {
            ready = true;
            w.getDuration((ms) => { length = ms; total.textContent = clock(ms); seek.disabled = false; show(0); });
            if (wanted) { wanted = false; start(); }
        });
        w.bind(E.PLAY, () => setOn(true));
        w.bind(E.PAUSE, () => setOn(false));
        w.bind(E.FINISH, () => { setOn(false); show(0); });
        w.bind(E.PLAY_PROGRESS, (e) => { if (!dragging) show(e.currentPosition); });
    }
    return { mount, pause: () => { wanted = false; if (on) w.pause(); } };
});

// ---------- which track is showing ----------
// The address keeps the current track (/music/#track-3), so links, refresh and Back return to it.
const linked = tracks.findIndex((t) => `#${t.id}` === location.hash);
history.scrollRestoration = 'manual';
const stepH = () => steps.firstElementChild.offsetHeight || 1;
let active = -1;
// SoundCloud's players are heavy, so they load once the record has settled: this track's, then the next one's.
let isSettled = false;
function settled() { isSettled = true; if (active >= 0) mountFrom(active); }
const mountFrom = (i) => players[i].mount().then(() => players[i + 1]?.mount());
function setActive(i) {
    if (i === active) return;
    if (active >= 0) {
        players[active].pause(); // lift the needle off the old track
        document.querySelector('.track-status').textContent = `Track ${i + 1} of ${tracks.length}: ${titleOf(tracks[i])}`; // for screen readers
    }
    active = i;
    if (isSettled) mountFrom(i);
    tracks.forEach((t, k) => { t.inert = k !== i; }); // only the visible track can be clicked or tabbed to
    history.replaceState(history.state, '', i ? `#${tracks[i].id}` : location.pathname + location.search);
    picks.forEach((d, k) => (k === i ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
}
function spy() {
    setActive(Math.max(0, Math.min(tracks.length - 1, Math.round(window.scrollY / stepH()))));
}

// ---------- turning the record ----------
const disc = document.querySelector('.vinyl-disc');
const RPM_DEG_PER_SEC = (100 / 3) * 6; // 33⅓ rpm
let pos = window.scrollY / stepH(); // where the record is, in tracks (1.5 = halfway from track 2 to 3)
let playAngle = 0;
let playedAt = 0; // the track that last spun the record
let running = false;
let last = 0;
let drawn = null, drawnStill = false;
function draw() {
    // reduced motion: nothing turns, the tracks simply swap
    const p = motion.reduced ? active : pos;
    disc.style.transform = motion.reduced ? 'none' : `rotate(${p * TURN + playAngle}deg)`;
    if (p === drawn && motion.reduced === drawnStill) return; // only the disc is spinning
    drawn = p;
    drawnStill = motion.reduced;
    faces.style.transform = motion.reduced ? 'none' : `rotate(${p * TURN}deg)`;
    const ease = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
    tracks.forEach((t, i) => {
        const away = Math.abs(p - i);
        const turn = motion.reduced ? 'none' : `rotate(${-i * TURN}deg)`;
        t.style.transform = turn;
        labels[i].style.transform = turn;
        t.style.opacity = Math.max(0, Math.min(1, 1.15 - away * 2.1)); // gone before the next one arrives
        t.style.visibility = away < 0.55 ? 'visible' : 'hidden';
        // covers, light and labels cross-fade: each one appears over the one before it
        const on = i === 0 ? 1 : ease((p - i) * 1.6 + 1.3);
        covers[i].style.opacity = glows[i].style.opacity = labels[i].style.opacity = on;
    });
}
function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const target = window.scrollY / stepH();
    if (playing > 0 && !motion.reduced) playAngle = (playAngle + RPM_DEG_PER_SEC * dt) % 360;
    else if (playAngle && Math.round(pos) !== playedAt) { // on the way to another track: come back upright
        playAngle += (360 - playAngle) * Math.min(1, dt * 7);
        if (360 - playAngle < 0.2) playAngle = 0;
    }
    if (playing > 0) playedAt = active;
    pos += (target - pos) * Math.min(1, dt * 7); // a little weight, like a real platter
    if (motion.reduced || Math.abs(target - pos) < 0.0006) pos = target;
    faces.style.willChange = pos === target ? '' : 'transform'; // its own layer while it turns, sharp text at rest
    draw();
    if (pos !== target || (playing > 0 && !motion.reduced) || (playAngle && active !== playedAt)) requestAnimationFrame(frame);
    else running = false;
}
function kick() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
}

// ---------- one scroll = one track ----------
// A wheel or trackpad gesture (a burst of events, including momentum) turns exactly one track.
// Touch uses the browser's own snap scrolling.
let goal = 0;       // the track we are heading to
let goalUntil = 0;  // …trust it until the smooth scroll has had time to finish
const heading = () => (performance.now() < goalUntil ? goal : active);
function goTo(i, instant = motion.reduced) {
    goal = Math.max(0, Math.min(tracks.length - 1, i));
    goalUntil = performance.now() + 900;
    window.scrollTo({ top: goal * stepH(), behavior: instant ? 'instant' : 'smooth' });
}
const menuOpen = () => document.querySelector('.menu[open]');
let lastWheel = 0;
let wheelLock = 0;
window.addEventListener('wheel', (e) => {
    if (menuOpen()) return;
    if (e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return; // pinch-zoom / sideways
    e.preventDefault();
    const now = performance.now();
    const newGesture = now - lastWheel > 160;
    lastWheel = now;
    if (!newGesture || now < wheelLock || Math.abs(e.deltaY) < 2) return;
    wheelLock = now + (motion.reduced ? 250 : 600);
    goTo(heading() + Math.sign(e.deltaY));
}, { passive: false });

window.addEventListener('keydown', (e) => {
    if (menuOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' && e.target.closest('a, button')) return;
    const by = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
    if (by) goTo(heading() + by);
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(tracks.length - 1);
    else return;
    e.preventDefault();
});

document.querySelector('.skip-link').addEventListener('click', (e) => { e.preventDefault(); tracks[active].focus(); });

window.addEventListener('scroll', () => { spy(); kick(); }, { passive: true });
let lastStep = stepH();
window.addEventListener('resize', () => {
    const h = stepH();
    if (h !== lastStep) { lastStep = h; goTo(active, true); pos = active; } // stay on the same track
    kick();
});


if (linked > 0) { goTo(linked, true); pos = linked; }
spy();
onMotion(kick);
draw();

if (root.classList.contains('arriving')) document.addEventListener('sweepdone', intro, { once: true });
else intro();
