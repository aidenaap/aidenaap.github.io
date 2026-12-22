// Music page: the sleeve fades in, the record slides out, and every track is printed on the record a
// quarter turn apart. Scrolling one step turns the record to the next track. While a track plays,
// the grooves and label also spin at 33⅓ rpm (the text and player stay put).

const root = document.documentElement;
root.classList.add('music-snap');

// ---------- reduced motion (same setting as the rest of the site) ----------
const mq = matchMedia('(prefers-reduced-motion: reduce)');
const store = {
    get() { try { return localStorage.getItem('wall-motion'); } catch { return null; } },
    set(v) { try { v ? localStorage.setItem('wall-motion', v) : localStorage.removeItem('wall-motion'); } catch { /* private mode */ } },
};
let reduced = false;
function applyMotion() {
    const pref = store.get();
    reduced = pref ? pref === 'reduced' : mq.matches;
    root.classList.toggle('reduced', reduced);
    document.querySelector('#motion-toggle')?.setAttribute('aria-pressed', String(reduced));
    const label = document.querySelector('.motion-label');
    if (label) label.textContent = reduced ? 'Motion reduced' : 'Reduce motion';
    kick();
}
mq.addEventListener('change', applyMotion);
document.querySelector('#motion-toggle')?.addEventListener('click', () => {
    const next = !reduced;
    store.set(next === mq.matches ? null : next ? 'reduced' : 'full');
    applyMotion();
});

// ---------- intro: waits for the resurfacer reveal, if we arrived with one ----------
const stage = document.querySelector('.stage');
function intro() {
    if (reduced) { stage.classList.add('is-shown', 'is-out', 'is-ready'); return; }
    requestAnimationFrame(() => {
        stage.classList.add('is-shown');
        setTimeout(() => stage.classList.add('is-out'), 550);
        setTimeout(() => stage.classList.add('is-ready'), 1350); // text appears as the record settles
    });
}

// ---------- tracks ----------
const TURN = 90; // degrees between tracks; positive turns clockwise, like a real record
const tracks = [...document.querySelectorAll('.track')];
const faces = document.querySelector('.faces');
const label = document.querySelector('.vinyl-label');
const dotsList = document.querySelector('.track-dots ol');

// The stage is fixed; these empty steps behind it give the page one snap point per track.
const steps = document.createElement('div');
steps.setAttribute('aria-hidden', 'true');
steps.append(...tracks.map(() => Object.assign(document.createElement('div'), { className: 'step' })));
document.querySelector('.music').append(steps);

const dots = tracks.map((t, i) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#${t.id}`;
    a.textContent = String(i + 1).padStart(2, '0');
    a.setAttribute('aria-label', `Track ${i + 1}: ${t.querySelector('h2').textContent.trim()}`);
    a.addEventListener('click', (e) => { e.preventDefault(); goTo(i); });
    li.append(a);
    dotsList.append(li);
    return a;
});

// SoundCloud: link button + (lazily) the embedded player for each track
const SC_WIDGET = 'https://w.soundcloud.com/player/?';
let scApi = null; // promise for the widget API (used to spin the record while playing)
const widgets = new Map(); // track → its player
let playing = 0;  // how many players are currently playing
function loadScApi() {
    scApi ??= new Promise((resolve) => {
        const s = document.createElement('script');
        s.src = 'https://w.soundcloud.com/player/api.js';
        s.onload = () => resolve(window.SC);
        s.onerror = () => resolve(null);
        document.head.append(s);
    });
    return scApi;
}
for (const t of tracks) {
    const url = t.dataset.sc?.trim();
    const open = t.querySelector('.sc-open');
    if (url) {
        open.href = url;
    } else {
        open.removeAttribute('href');
        open.classList.add('is-disabled');
        open.setAttribute('aria-disabled', 'true');
        open.lastChild.textContent = ' SoundCloud link to come';
        const empty = document.createElement('div');
        empty.className = 'player-empty';
        empty.textContent = 'Player to come';
        t.querySelector('.player').append(empty);
    }
}
function mountPlayer(t) {
    const url = t?.dataset.sc?.trim();
    if (!url || t.querySelector('iframe')) return;
    const f = document.createElement('iframe');
    f.title = `${t.querySelector('h2').textContent.trim()} on SoundCloud`;
    f.allow = 'autoplay';
    f.loading = 'lazy';
    f.src = SC_WIDGET + new URLSearchParams({
        url, color: '#f8b500', auto_play: 'false', hide_related: 'true', show_comments: 'false',
        show_user: 'true', show_reposts: 'false', show_teaser: 'false', visual: 'false',
    });
    t.querySelector('.player').append(f);
    loadScApi().then((SC) => {
        if (!SC?.Widget) return;
        const w = SC.Widget(f);
        widgets.set(t, w);
        let on = false;
        const set = (v) => { if (v !== on) { on = v; playing += v ? 1 : -1; kick(); } };
        w.bind(SC.Widget.Events.PLAY, () => set(true));
        w.bind(SC.Widget.Events.PAUSE, () => set(false));
        w.bind(SC.Widget.Events.FINISH, () => set(false));
    });
}

// ---------- which track is showing ----------
// The address keeps the current track (/music/#track-3), so links, refresh and Back return to it.
const linked = tracks.findIndex((t) => `#${t.id}` === location.hash);
history.scrollRestoration = 'manual';
const stepH = () => steps.firstElementChild.offsetHeight || 1;
let active = -1;
function setActive(i) {
    if (i === active) return;
    if (active >= 0) widgets.get(tracks[active])?.pause(); // lift the needle off the old track
    active = i;
    label.style.setProperty('--label', tracks[i].dataset.label || 'var(--accent)');
    mountPlayer(tracks[i]);
    mountPlayer(tracks[i + 1]); // get the next one ready
    tracks.forEach((t, k) => { t.inert = k !== i; }); // only the visible track can be clicked or tabbed to
    history.replaceState(history.state, '', i ? `#${tracks[i].id}` : location.pathname + location.search);
    dots.forEach((d, k) => (k === i ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
}
function spy() {
    setActive(Math.max(0, Math.min(tracks.length - 1, Math.round(window.scrollY / stepH()))));
}

// ---------- turning the record ----------
const disc = document.querySelector('.vinyl-disc');
const RPM_DEG_PER_SEC = (100 / 3) * 6; // 33⅓ rpm
let pos = window.scrollY / stepH(); // where the record is, in tracks (1.5 = halfway from track 2 to 3)
let playAngle = 0;
let running = false;
let last = 0;
function draw() {
    // reduced motion: nothing turns, the tracks simply swap
    const p = reduced ? active : pos;
    faces.style.transform = reduced ? 'none' : `rotate(${p * TURN}deg)`;
    disc.style.transform = reduced ? 'none' : `rotate(${p * TURN + playAngle}deg)`;
    tracks.forEach((t, i) => {
        const away = Math.abs(p - i);
        t.style.transform = reduced ? 'none' : `rotate(${-i * TURN}deg)`;
        t.style.opacity = Math.max(0, Math.min(1, 1.15 - away * 2.1)); // fades out before the next one arrives
        t.style.visibility = away < 0.55 ? 'visible' : 'hidden';
    });
}
function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const target = window.scrollY / stepH();
    if (playing > 0 && !reduced) playAngle = (playAngle + RPM_DEG_PER_SEC * dt) % 360;
    pos += (target - pos) * Math.min(1, dt * 7); // a little weight, like a real platter
    if (reduced || Math.abs(target - pos) < 0.0006) pos = target;
    draw();
    if (pos !== target || (playing > 0 && !reduced)) requestAnimationFrame(frame);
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
function goTo(i, instant = reduced) {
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
    wheelLock = now + (reduced ? 250 : 600);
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
applyMotion();
draw();

if (root.classList.contains('arriving')) document.addEventListener('sweepdone', intro, { once: true });
else intro();
