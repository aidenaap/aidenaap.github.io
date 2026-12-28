// Center-ice landing page.
// Your cursor is a right-shot hockey stick: it carves skate marks and plays the puck. Settle the puck
// in a faceoff circle to open that page (the circles are real links too), score in either net, and
// leave it idle for the resurfacer. rink-scene.js draws it, rink-art.js holds the artwork and sizes.

import { RINK, HW, HH, SPOTS, SPOT_R, GOAL, roundedRectPath } from './rink-art.js';
import { createScene, loop, lengths, FOV, BOARD_T, GLASS_H } from './rink-scene.js';
import { motion, onMotion } from './motion.js';
import { leaveTo } from './sweep.js';

// ---------- tuning ----------
const PUCK_R = 1.5;           // ft (scaled up ~12× so it reads on screen)
const WALL_E = 0.72;          // bounce off boards
const STICK_E = 0.9;          // bounce off the stick
const MAX_V = 170;            // ft/s
const IDLE_MS = 20000;        // before the resurfacer comes out
const REST_MS = 45000;        // between resurfacer runs
const FADE_MS = 14000;        // skate marks are gone this long after the last one
const KB_SPEED = 55;          // keyboard skating speed, ft/s
// stick blade in its own space: heel → toe (curves forward at the toe, right shot)
const BLADE = { heel: [-2.3, 0.1], toe: [2.4, -0.55], r: 0.65 };

const root = document.documentElement;
const $ = (s) => document.querySelector(s);
const canvas = $('.rink-canvas');
const chip = $('.rink-chip');
const spotEls = new Map([...document.querySelectorAll('[data-spot]')].map((el) => [el.dataset.spot, el]));

// ---------- goal horn (off until the visitor turns it on) ----------
const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* private mode */ } },
};
let soundOn = store.get('rink-sound') === 'on';
let actx = null;
function applySound() {
    const b = $('#sound-toggle');
    b?.setAttribute('aria-pressed', String(soundOn));
    b?.setAttribute('aria-label', soundOn ? 'Goal horn on' : 'Goal horn off');
}
$('#sound-toggle')?.addEventListener('click', () => {
    soundOn = !soundOn;
    store.set('rink-sound', soundOn ? 'on' : null);
    if (soundOn) actx ??= new AudioContext(); // created inside the click so browsers allow it
    actx?.resume();
    applySound();
});
function playHorn() {
    if (!soundOn) return;
    actx ??= new AudioContext();
    const t = actx.currentTime;
    const gain = actx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.06);
    gain.gain.setValueAtTime(0.16, t + 1.3);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.9);
    const lp = actx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1300;
    lp.connect(gain).connect(actx.destination);
    for (const f of [233, 294, 349]) {
        const o = actx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.connect(lp);
        o.start(t);
        o.stop(t + 1.95);
    }
}

// ---------- scene ----------
// skate marks, snow and resurfacer water live on one fading canvas
const trail = document.createElement('canvas');
trail.width = 1024;
trail.height = Math.round((1024 * RINK.W) / RINK.L);
const tctx = trail.getContext('2d');
const TS = trail.width / RINK.L; // px per ft
tctx.lineCap = 'round';

let scene;
try {
    scene = createScene(canvas, trail, PUCK_R);
} catch (err) {
    console.warn('WebGL unavailable, showing plain links:', err);
    root.classList.add('no-rink');
    throw err; // the HTML fallback is already on screen
}
// Phones can take the GPU away while you are in another app: rebuild the picture when it returns
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => {
    scene = createScene(canvas, trail, PUCK_R);
    marksChanged = true;
    layout();
});

// ---------- state ----------
const puck = { x: 0, z: 0, vx: 0, vz: 0 };
const stick = { x: 0, z: 10, vx: 0, vz: 0, active: false, t: 0, peak: 0, peakT: 0, pdx: 0, pdz: 0, yaw: 0 };
const zam = { active: false, s: 0, seg: 1, speed: 26, lastRun: -1e9, opacity: 0, x: 0, z: 0, vx: 0, vz: 0, dx: 1, dz: 0, prev: null };
// Lap 1 hugs the boards (centre 5.6 ft in): its 7.8 ft width clears the boards and the back of each net.
// Lap 2 (21 ft in) stays in front of the nets.
zam.path = [...loop(-5.6, 10), ...loop(-21, 10)];
zam.lens = lengths(zam.path);
zam.total = zam.lens.at(-1);
const keys = new Set();
let kbPlay = false;
let hasMarks = false, marksChanged = false, lastCarve = -1e9, lastFade = 0;
let lastInteraction = performance.now();
let pending = null;           // puck settling in a circle
let goalState = null;         // { side, t }
let lamp = -1;                // which goal lamp is lit
let goals = Number(sessionStorage.getItem('rink-goals') || 0);
let touched = false;

// Reduced motion turns the rink into a still picture: no puck, no stick, no resurfacer,
// the normal cursor, and the faceoff circles as plain links.
function applyMotion() {
    if (motion.reduced) {
        dropStick();
        resetPuck();
        for (const el of spotEls.values()) el.classList.remove('has-puck');
        if (zam.active) endResurfacer(performance.now());
        if (document.activeElement === play) play.blur();
        clearMarks();
    }
    chip.dataset.hint = hintText();
    setChip('');
    invalidate();
}
function resetPuck() {
    Object.assign(puck, { x: 0, z: 0, vx: 0, vz: 0 });
    pending = null;
}

// ---------- layout ----------
function layout() {
    const w = window.innerWidth, h = window.innerHeight;
    const portrait = w < h * 0.9;
    scene.resize(w, h, portrait);
    stick.yaw = portrait ? -Math.PI / 2 : 0;

    // move the camera until the whole rink, glass included, fits between the top bar and the hint
    const tilt = ((portrait ? 16 : 24) * Math.PI) / 180;
    const top = 1 - (2 * 84) / h, bottom = -1 + (2 * 70) / h, side = 1 - (2 * 20) / w;
    let D = 320, tz = 0;
    for (let i = 0; i < 6; i++) {
        scene.look(D, tz, tilt);
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, RINK.H + GLASS_H]) {
            const p = scene.project(sx * (HW + BOARD_T), sz * (HH + BOARD_T), y);
            minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
        }
        tz -= ((maxY + minY) / 2 - (top + bottom) / 2) * D * Math.tan((FOV * Math.PI) / 360);
        D *= Math.max((maxX - minX) / 2 / side, (maxY - minY) / (top - bottom));
    }
    scene.applyCamera();
    placeSpots(w, h);
    invalidate();
}

// Each faceoff circle becomes one link shaped exactly like the painted circle on screen:
// the circle is traced at 64 points through the same camera into an SVG path, which is both
// the clickable area and the hover/focus ring. The label sits on the faceoff dot.
const SVG_NS = 'http://www.w3.org/2000/svg';
function ringFor(el) {
    let svg = el.querySelector('.spot-ring');
    if (!svg) {
        svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'spot-ring');
        svg.setAttribute('aria-hidden', 'true');
        for (const cls of ['ring-focus', 'ring']) {
            const path = document.createElementNS(SVG_NS, 'path');
            path.setAttribute('class', cls);
            svg.append(path);
        }
        el.prepend(svg);
    }
    return svg;
}
function placeSpots(vw, vh) {
    const screenOf = (x, z) => {
        const p = scene.project(x, z);
        return { x: ((p.x + 1) / 2) * vw, y: ((1 - p.y) / 2) * vh };
    };
    for (const s of SPOTS) {
        const el = spotEls.get(s.id);
        if (!el) continue;
        const pts = [];
        for (let i = 0; i < 64; i++) {
            const a = (i / 64) * Math.PI * 2;
            pts.push(screenOf(s.x + Math.cos(a) * SPOT_R, s.z + Math.sin(a) * SPOT_R));
        }
        const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
        const minX = Math.min(...xs), minY = Math.min(...ys);
        const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
        const local = pts.map((p) => [(p.x - minX).toFixed(1), (p.y - minY).toFixed(1)]);
        const dot = screenOf(s.x, s.z);

        el.closest('li').style.transform = `translate(${minX + w / 2}px, ${minY + h / 2}px)`;
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        el.style.setProperty('--dot-x', `${dot.x - (minX + w / 2)}px`);
        el.style.setProperty('--dot-y', `${dot.y - (minY + h / 2)}px`);

        const svg = ringFor(el);
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        const d = `M${local.map(([x, y]) => `${x},${y}`).join('L')}Z`;
        svg.querySelectorAll('path').forEach((p) => p.setAttribute('d', d));
    }
}

// ---------- pointer → stick ----------
function onIce(x, z, pad = 0) {
    if (Math.abs(x) > HW - pad || Math.abs(z) > HH - pad) return false;
    const cx = Math.abs(x) - (HW - RINK.R), cz = Math.abs(z) - (HH - RINK.R);
    return !(cx > 0 && cz > 0 && Math.hypot(cx, cz) > RINK.R - pad);
}
function moveStick(p, now) {
    if (stick.active) {
        const dt = Math.max((now - stick.t) / 1000, 1 / 240);
        stick.vx = stick.vx * 0.4 + ((p.x - stick.x) / dt) * 0.6;
        stick.vz = stick.vz * 0.4 + ((p.z - stick.z) / dt) * 0.6;
        if (Math.hypot(p.x - stick.x, p.z - stick.z) > 0.05) carveSkate(stick, p);
        const sp = Math.hypot(stick.vx, stick.vz);
        if (sp > stick.peak || now - stick.peakT > 200) {
            stick.peak = sp; stick.peakT = now;
            stick.pdx = stick.vx / (sp || 1); stick.pdz = stick.vz / (sp || 1);
        }
    } else {
        stick.vx = stick.vz = 0;
    }
    stick.x = p.x; stick.z = p.z; stick.t = now; stick.active = true;
    lastInteraction = now;
    invalidate();
}
function onPointerMove(e) {
    if (motion.reduced) return;
    const p = scene.unproject((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
    if (!p || !onIce(p.x, p.z, 1)) { if (!kbPlay) dropStick(); return; }
    moveStick(p, performance.now());
}
function dropStick() {
    if (!stick.active) return;
    stick.active = false;
    stick.vx = stick.vz = stick.peak = 0;
    invalidate();
}
window.addEventListener('pointermove', onPointerMove, { passive: true });
canvas.addEventListener('pointerdown', onPointerMove);
window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') dropStick(); });
window.addEventListener('pointercancel', dropStick);
document.addEventListener('pointerout', (e) => { if (!e.relatedTarget && !kbPlay) dropStick(); });

// blade as a capsule in rink space
function bladeSegment() {
    const c = Math.cos(stick.yaw), s = Math.sin(stick.yaw);
    const tf = ([lx, lz]) => [stick.x + lx * c + lz * s, stick.z - lx * s + lz * c];
    return [tf(BLADE.heel), tf(BLADE.toe)];
}

// ---------- keyboard play ----------
const play = $('.rink-play');
play?.addEventListener('focus', () => {
    kbPlay = true;
    root.classList.add('kb-play');
    if (!stick.active) moveStick({ x: puck.x - 6, z: puck.z + 8 }, performance.now());
    setChip('Arrows skate · Space shoots · Tab moves on');
});
play?.addEventListener('blur', () => {
    kbPlay = false;
    keys.clear();
    root.classList.remove('kb-play');
    setChip('');
});
play?.addEventListener('keydown', (e) => {
    if (e.key.startsWith('Arrow')) { keys.add(e.key); e.preventDefault(); }
    else if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); shoot(); }
    else if (e.key === 'Escape') play.blur();
    lastInteraction = performance.now();
    wake();
});
play?.addEventListener('keyup', (e) => keys.delete(e.key));

function keyboardSkate(dt, now) {
    if (!kbPlay) return;
    const sx = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    const sz = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
    if (!sx && !sz) { stick.vx = stick.vz = 0; return; }
    // screen directions → rink space (the rink is rotated on phones)
    const c = Math.cos(stick.yaw), s = -Math.sin(stick.yaw);
    const n = Math.hypot(sx, sz);
    const lx = (sx * c - sz * s) / n, lz = (sx * s + sz * c) / n;
    const next = { x: stick.x + lx * KB_SPEED * dt, z: stick.z + lz * KB_SPEED * dt };
    if (!onIce(next.x, next.z, 3)) return;
    carveSkate(stick, next);
    stick.vx = lx * KB_SPEED; stick.vz = lz * KB_SPEED;
    stick.x = next.x; stick.z = next.z; stick.t = now;
    invalidate();
}
function shoot() {
    const dx = puck.x - stick.x, dz = puck.z - stick.z, d = Math.hypot(dx, dz);
    if (d > 10) { setChip('Skate closer to the puck'); return; }
    const power = 75;
    puck.vx += (dx / (d || 1)) * power;
    puck.vz += (dz / (d || 1)) * power;
    firstTouch();
    wake();
}

// ---------- marks on the ice ----------
const P = (x, z) => [(x + HW) * TS, (z + HH) * TS];
function carveSkate(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
    const ox = (-dz / d) * 0.38, oz = (dx / d) * 0.38; // two blade edges
    for (const k of [-1, 1]) {
        const [ax, ay] = P(a.x + ox * k, a.z + oz * k), [bx, by] = P(b.x + ox * k, b.z + oz * k);
        tctx.beginPath(); tctx.moveTo(ax, ay); tctx.lineTo(bx, by);
        tctx.strokeStyle = 'rgba(79,149,158,0.5)'; tctx.lineWidth = 1.1; tctx.stroke();
        tctx.strokeStyle = 'rgba(255,255,255,0.95)'; tctx.lineWidth = 0.5; tctx.stroke();
    }
    marked();
}
function spray(x, z, dx, dz) {
    const base = Math.atan2(dz, dx);
    tctx.save(); // snow can fly past the boards: keep it on the ice
    roundedRectPath(tctx, 0, 0, trail.width, trail.height, RINK.R * TS);
    tctx.clip();
    for (let i = 0; i < 46; i++) {
        const ang = base + (Math.random() - 0.5) * 1.7;
        const dist = 1.2 + Math.random() * 6;
        const [px, py] = P(x + Math.cos(ang) * dist, z + Math.sin(ang) * dist);
        const r = 0.6 + Math.random() * 1.6;
        tctx.fillStyle = 'rgba(79,149,158,0.22)';
        tctx.beginPath(); tctx.arc(px + 0.6, py + 0.6, r + 0.5, 0, Math.PI * 2); tctx.fill();
        tctx.fillStyle = 'rgba(255,255,255,0.95)';
        tctx.beginPath(); tctx.arc(px, py, r, 0, Math.PI * 2); tctx.fill();
    }
    tctx.restore();
    marked();
}
function marked() { hasMarks = marksChanged = true; lastCarve = performance.now(); }
function clearMarks() {
    tctx.clearRect(0, 0, trail.width, trail.height);
    hasMarks = false;
    marksChanged = true;
}
function fadeMarks(now) {
    if (!hasMarks || now - lastFade < 100) return false;
    lastFade = now;
    if (now - lastCarve > FADE_MS) { clearMarks(); return true; }
    tctx.globalCompositeOperation = 'destination-out';
    tctx.fillStyle = 'rgba(0,0,0,0.045)';
    tctx.fillRect(0, 0, trail.width, trail.height);
    tctx.globalCompositeOperation = 'source-over';
    marksChanged = true;
    return true;
}

// ---------- resurfacer ----------
function startResurfacer() {
    Object.assign(zam, { active: true, s: 0, seg: 1, prev: null });
    invalidate();
}
function endResurfacer(now) {
    zam.active = false;
    zam.lastRun = now;
    zam.vx = zam.vz = 0;
}
function updateResurfacer(dt, now) {
    if (!zam.active) return false;
    zam.s += zam.speed * dt;
    if (zam.s >= zam.total) { endResurfacer(now); needsRender = true; return true; }
    while (zam.seg < zam.lens.length - 1 && zam.lens[zam.seg] < zam.s) zam.seg++;
    const i = zam.seg;
    const [ax, az] = zam.path[i - 1], [bx, bz] = zam.path[i];
    const t = (zam.s - zam.lens[i - 1]) / (zam.lens[i] - zam.lens[i - 1] || 1);
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const sl = Math.hypot(bx - ax, bz - az) || 1;
    const tdx = (bx - ax) / sl, tdz = (bz - az) / sl;
    zam.dx += (tdx - zam.dx) * Math.min(1, dt * 6);
    zam.dz += (tdz - zam.dz) * Math.min(1, dt * 6);
    zam.vx = tdx * zam.speed; zam.vz = tdz * zam.speed;
    zam.x = x; zam.z = z;
    // fade in for the first second, out for the last
    zam.opacity = Math.min(1, zam.s / 26, (zam.total - zam.s) / 26);
    // wipe marks behind it and leave a wet, glossy lane
    const back = { x: x - zam.dx * 6, z: z - zam.dz * 6 };
    if (zam.prev) {
        const [ax2, ay2] = P(zam.prev.x, zam.prev.z), [bx2, by2] = P(back.x, back.z);
        tctx.lineWidth = 8 * TS;
        tctx.globalCompositeOperation = 'destination-out';
        tctx.strokeStyle = 'rgba(0,0,0,1)';
        tctx.beginPath(); tctx.moveTo(ax2, ay2); tctx.lineTo(bx2, by2); tctx.stroke();
        tctx.globalCompositeOperation = 'source-over';
        tctx.strokeStyle = 'rgba(255,255,255,0.28)';
        tctx.lineWidth = 7.4 * TS;
        tctx.beginPath(); tctx.moveTo(ax2, ay2); tctx.lineTo(bx2, by2); tctx.stroke();
        marked();
    }
    zam.prev = back;
    return true;
}

// ---------- physics ----------
function collideCapsule(ax, az, bx, bz, rad, ovx = 0, ovz = 0, e = WALL_E) {
    const abx = bx - ax, abz = bz - az;
    const t = Math.max(0, Math.min(1, ((puck.x - ax) * abx + (puck.z - az) * abz) / (abx * abx + abz * abz || 1)));
    const cx = ax + abx * t, cz = az + abz * t;
    const dx = puck.x - cx, dz = puck.z - cz, d = Math.hypot(dx, dz), min = rad + PUCK_R;
    if (d >= min) return false;
    const nx = d > 1e-6 ? dx / d : 0, nz = d > 1e-6 ? dz / d : -1;
    puck.x = cx + nx * min;
    puck.z = cz + nz * min;
    const rel = (puck.vx - ovx) * nx + (puck.vz - ovz) * nz;
    if (rel < 0) { puck.vx -= (1 + e) * rel * nx; puck.vz -= (1 + e) * rel * nz; }
    return true;
}
const NET_SEGMENTS = [];
for (const side of [-1, 1]) {
    const gx = side * GOAL.x, bx = side * (GOAL.x + GOAL.depth), H = GOAL.half;
    NET_SEGMENTS.push([gx, -H, gx, -H, GOAL.post], [gx, H, gx, H, GOAL.post]); // posts
    NET_SEGMENTS.push([gx, -H, bx, -H, 0.2], [gx, H, bx, H, 0.2], [bx, -H, bx, H, 0.2]); // sides + back
}

function firstTouch() {
    if (touched) return;
    touched = true;
    root.classList.add('puck-touched');
}

function step(dt, now) {
    if (motion.reduced) return false;
    keyboardSkate(dt, now);
    // a cursor that has stopped has no speed; a hard stop throws snow
    if (!kbPlay && now - stick.t > 60) {
        if (stick.peak > 70 && now - stick.peakT < 200) spray(stick.x, stick.z, stick.pdx, stick.pdz);
        stick.peak = 0;
        stick.vx *= 0.5; stick.vz *= 0.5;
        if (Math.hypot(stick.vx, stick.vz) < 0.5) stick.vx = stick.vz = 0;
    }
    const zamMoving = updateResurfacer(dt, now);

    const SUB = 4, h = dt / SUB;
    const decay = Math.exp(-0.42 * h); // ice friction
    const blade = stick.active && bladeSegment();
    for (let i = 0; i < SUB; i++) {
        puck.x += puck.vx * h;
        puck.z += puck.vz * h;

        if (blade) {
            const [[ax, az], [bx, bz]] = blade;
            if (collideCapsule(ax, az, bx, bz, BLADE.r, stick.vx, stick.vz, STICK_E)) firstTouch();
        }
        if (zam.active) collideCapsule(zam.x - zam.dx * 5, zam.z - zam.dz * 5, zam.x + zam.dx * 5, zam.z + zam.dz * 5, 3.6, zam.vx, zam.vz, 0.5);
        for (const [ax, az, bx, bz, r] of NET_SEGMENTS) collideCapsule(ax, az, bx, bz, r);

        // boards: straight sections, then rounded corners
        const lx = HW - PUCK_R, lz = HH - PUCK_R;
        if (Math.abs(puck.x) > lx) { puck.x = Math.sign(puck.x) * lx; puck.vx = -puck.vx * WALL_E; }
        if (Math.abs(puck.z) > lz) { puck.z = Math.sign(puck.z) * lz; puck.vz = -puck.vz * WALL_E; }
        const ccx = HW - RINK.R, ccz = HH - RINK.R;
        if (Math.abs(puck.x) > ccx && Math.abs(puck.z) > ccz) {
            const cx = Math.sign(puck.x) * ccx, cz = Math.sign(puck.z) * ccz;
            const dx = puck.x - cx, dz = puck.z - cz, d = Math.hypot(dx, dz), max = RINK.R - PUCK_R;
            if (d > max) {
                const nx = dx / d, nz = dz / d;
                puck.x = cx + nx * max; puck.z = cz + nz * max;
                const vn = puck.vx * nx + puck.vz * nz;
                if (vn > 0) { puck.vx -= (1 + WALL_E) * vn * nx; puck.vz -= (1 + WALL_E) * vn * nz; }
            }
        }

        puck.vx *= decay; puck.vz *= decay;
        const sp = Math.hypot(puck.vx, puck.vz);
        if (sp > MAX_V) { puck.vx *= MAX_V / sp; puck.vz *= MAX_V / sp; }
    }
    let speed = Math.hypot(puck.vx, puck.vz);
    if (speed < 0.15) { puck.vx = puck.vz = 0; speed = 0; }
    if (speed > 0) lastInteraction = Math.max(lastInteraction, now - IDLE_MS + 3000);

    checkGoal(now);
    if (!goalState) checkSpots(now, speed);
    return speed > 0 || zamMoving;
}

// ---------- goals ----------
function checkGoal(now) {
    if (goalState) {
        const t = now - goalState.t;
        const on = Math.floor(t / 160) % 2 === 0 && t < 1800;
        lamp = on ? (goalState.side < 0 ? 0 : 1) : -1;
        if (t > 2000) {
            goalState = null;
            root.classList.remove('goal');
            lamp = -1;
            resetPuck(); // back to centre ice
            setChip('');
        }
        invalidate();
        return;
    }
    for (const side of [-1, 1]) {
        const x = side * puck.x;
        if (x > GOAL.x + PUCK_R * 0.6 && x < GOAL.x + GOAL.depth && Math.abs(puck.z) < GOAL.half) {
            goals += 1;
            try { sessionStorage.setItem('rink-goals', String(goals)); } catch { /* ignore */ }
            goalState = { side, t: now };
            root.classList.add('goal');
            setChip(goals === 1 ? 'Goal!' : `Goal! That's ${goals}.`);
            playHorn();
            return;
        }
    }
}

// ---------- faceoff circles as navigation ----------
let spotNow = null; // the circle the puck is in
const NAMES = { portfolio: 'Portfolio', resume: 'Resume', music: 'Music', contact: 'Contact' };
function checkSpots(now, speed) {
    const spot = SPOTS.find((s) => Math.hypot(puck.x - s.x, puck.z - s.z) < SPOT_R - PUCK_R);
    if (spot !== spotNow) {
        spotEls.get(spotNow?.id)?.classList.remove('has-puck');
        spotEls.get(spot?.id)?.classList.add('has-puck');
        spotNow = spot;
    }
    if (!spot || speed > 3) {
        if (pending && !pending.done) setChip('');
        if (!spot) pending = null;
        else if (pending) pending.at = now;
        return;
    }
    if (!pending || pending.id !== spot.id) { pending = { id: spot.id, at: now, done: false }; return; }
    if (pending.done || now - pending.at < 250) return;
    const { href } = spotEls.get(spot.id);
    pending.done = true;
    setChip(`Opening ${NAMES[spot.id]}…`);
    setTimeout(() => { if (pending?.id === spot.id) leaveTo(href); }, 450);
}

function setChip(text) {
    const next = text || chip.dataset.hint || '';
    if (chip.textContent !== next) chip.textContent = next; // it is a live region: only touch it for news
    chip.classList.toggle('is-message', !!text);
}

// ---------- loop: runs only while something moves, then sleeps ----------
let last = 0, raf = 0, sleep = 0, inFrame = false, needsRender = true;
function invalidate() { needsRender = true; wake(); }
function wake() {
    if (raf || inFrame) return;
    clearTimeout(sleep);
    last = performance.now();
    raf = requestAnimationFrame(frame);
}
function frame(now) {
    raf = 0;
    inFrame = true;
    const dt = Math.max(0, Math.min((now - last) / 1000, 1 / 20));
    last = now;
    const rested = () => Math.max(lastInteraction + IDLE_MS, zam.lastRun + REST_MS) - now;
    if (!motion.reduced && !zam.active && !goalState && rested() < 0) startResurfacer();
    const moving = step(dt, now);
    const faded = fadeMarks(now);
    if (moving || faded || needsRender) {
        needsRender = false;
        scene.draw({ puck: !motion.reduced && puck, stick: stick.active && stick, zam: zam.active && zam, lamp, marks: hasMarks, marksChanged });
        marksChanged = false;
    }
    inFrame = false;

    const settling = stick.peak || stick.vx || stick.vz || (pending && !pending.done);
    if (moving || needsRender || goalState || settling || (kbPlay && keys.size)) raf = requestAnimationFrame(frame);
    else if (hasMarks) sleep = setTimeout(wake, 100);                          // marks fade ten times a second
    else if (!motion.reduced) sleep = setTimeout(wake, Math.max(rested(), 0) + 20); // next resurfacer
}

window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    resetPuck(); // back from another page
    setChip('');
    layout();
});

const coarse = matchMedia('(pointer: coarse)').matches;
function hintText() {
    if (motion.reduced) return 'Pick a faceoff circle to open a page';
    return coarse ? 'Drag to skate · Push the puck into a circle' : 'Skate with your stick · Shoot the puck into a circle, or score';
}
let resizing = 0;
window.addEventListener('resize', () => { resizing ||= requestAnimationFrame(() => { resizing = 0; layout(); }); });
onMotion(applyMotion);
applyMotion();
applySound();
layout();
root.classList.add('rink-ready');
