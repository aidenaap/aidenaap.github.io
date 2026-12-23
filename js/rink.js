// Center-ice landing page (pass 2).
// Overhead rink in Three.js. Your cursor is a right-shot hockey stick: it carves skate
// marks and plays the puck. Settle the puck in a faceoff circle to open that page (the
// circles are real links too), score in either net, and leave it idle for the resurfacer.

import {
    WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, PlaneGeometry, BoxGeometry,
    CylinderGeometry, CircleGeometry, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial,
    MeshStandardMaterial, CanvasTexture, Vector3, Plane, Raycaster, Vector2, HemisphereLight,
    DirectionalLight, SRGBColorSpace, DoubleSide, RepeatWrapping,
} from '../vendor/three.min.js';
import {
    RINK, HW, HH, COLORS, SPOTS, SPOT_R, GOAL, GLASS_PANEL_FT, drawIce, boardAds, drawAds, drawLogo, drawGlass,
    drawCrowd, drawNetting, roundedRectPath,
} from './rink-art.js';
import { leaveTo } from './sweep.js';

// ---------- tuning ----------
const PUCK_R = 1.5;           // ft (scaled up ~12× so it reads on screen)
const FOV = 32;
const BOARD_T = 1.2;          // board thickness
const GLASS_H = 5;            // glass above the boards
const WALL_E = 0.72;          // bounce off boards
const STICK_E = 0.9;          // bounce off the stick
const MAX_V = 170;            // ft/s
const IDLE_MS = 20000;        // before the resurfacer comes out
const KB_SPEED = 55;          // keyboard skating speed, ft/s
// stick blade in its own space: heel → toe (curves forward at the toe, right shot)
const BLADE = { heel: [-2.3, 0.1], toe: [2.4, -0.55], r: 0.65 };

const root = document.documentElement;
const $ = (s) => document.querySelector(s);
const canvas = $('.rink-canvas');
const chip = $('.rink-chip');
const spotEls = new Map([...document.querySelectorAll('[data-spot]')].map((el) => [el.dataset.spot, el]));
const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* private mode */ } },
};

// ---------- motion preference (shared with the portfolio page) ----------
const mq = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = false;
function applyMotion() {
    const pref = store.get('wall-motion');
    reduced = pref ? pref === 'reduced' : mq.matches;
    root.classList.toggle('reduced', reduced);
    $('#motion-toggle')?.setAttribute('aria-pressed', String(reduced));
    const label = $('.motion-label');
    if (label) label.textContent = reduced ? 'Motion reduced' : 'Reduce motion';
    setGame(!reduced); // only called after the scene is built (see the end of this file)
}

// Reduced motion turns the rink into a still picture: no puck, no stick, no resurfacer,
// the normal cursor, and the faceoff circles as plain links.
function setGame(on) {
    puckMesh.visible = on;
    if (!on) {
        dropStick();
        Object.assign(puck, { x: 0, z: 0, vx: 0, vz: 0 });
        pending = null;
        for (const el of spotEls.values()) el.classList.remove('has-puck');
        if (zam.active) endResurfacer(performance.now());
        if (document.activeElement === play) play.blur();
        // clear any skate marks so the still picture is clean
        tctx.clearRect(0, 0, trail.width, trail.height);
        trailTex.needsUpdate = true;
    }
    chip.dataset.hint = hintText();
    setChip('');
    needsRender = true;
}
mq.addEventListener('change', applyMotion);
$('#motion-toggle')?.addEventListener('click', () => {
    const next = !reduced;
    store.set('wall-motion', next === mq.matches ? null : next ? 'reduced' : 'full');
    applyMotion();
});

// ---------- goal horn (off until the visitor turns it on) ----------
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

// ---------- renderer ----------
let renderer;
try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (err) {
    console.warn('WebGL unavailable, showing plain links:', err);
    root.classList.add('no-rink');
    throw err; // the HTML fallback is already on screen
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = SRGBColorSpace;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

const scene = new Scene();
const camera = new PerspectiveCamera(FOV, 1, 1, 3000);
const rink = new Group(); // rotated 90° on portrait screens
scene.add(rink);
scene.add(new HemisphereLight(COLORS.pale, COLORS.sea, 1.6));
const sun = new DirectionalLight('#ffffff', 1.5);
sun.position.set(-40, 120, 60);
scene.add(sun);

const tex = (c, repeat = false) => {
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = MAX_ANISO;
    if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
    return t;
};
const flat = (mesh, y = 0) => { mesh.rotation.x = -Math.PI / 2; mesh.position.y = y; return mesh; };
const std = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.05, ...extra });

// arena floor + crowd, beyond the boards
const crowd = flat(new Mesh(new PlaneGeometry(RINK.L * 2.6, RINK.W * 4.2),
    new MeshBasicMaterial({ map: tex(drawCrowd()), transparent: true, depthWrite: false })), -0.4);
crowd.renderOrder = -1;
rink.add(crowd);

// ice
rink.add(flat(new Mesh(new PlaneGeometry(RINK.L, RINK.W),
    new MeshBasicMaterial({ map: tex(drawIce()), transparent: true }))));

// centre logo (counter-rotated so it stays upright on phones)
const logo = new Group();
logo.add(flat(new Mesh(new CircleGeometry(15, 96),
    new MeshBasicMaterial({ map: tex(drawLogo()), transparent: true, depthWrite: false })), 0.015));
rink.add(logo);

// skate marks, puck streaks, snow and resurfacer water live on one fading canvas
const trail = document.createElement('canvas');
trail.width = 1024;
trail.height = Math.round((1024 * RINK.W) / RINK.L);
const tctx = trail.getContext('2d');
const TS = trail.width / RINK.L; // px per ft
roundedRectPath(tctx, 0, 0, trail.width, trail.height, RINK.R * TS);
tctx.clip();
tctx.lineCap = 'round';
const trailTex = tex(trail);
const trailMesh = flat(new Mesh(new PlaneGeometry(RINK.L, RINK.W),
    new MeshBasicMaterial({ map: trailTex, transparent: true, depthWrite: false })), 0.02);
trailMesh.renderOrder = 1;
rink.add(trailMesh);

// ---------- boards and glass ----------
function cornerCenter(inset, k) {
    const hw = HW + inset, hh = HH + inset, r = RINK.R + inset;
    return [[hw - r, hh - r], [-(hw - r), hh - r], [-(hw - r), -(hh - r)], [hw - r, -(hh - r)]][k];
}
// Points along the rounded-rect outline, corner by corner, from angle a0 to a1 (degrees).
function pathSection(inset, a0, a1, seg = 18) {
    const r = RINK.R + inset;
    const pts = [];
    for (let a = a0; a < a1 + 1e-6; a += 90) {
        const k = Math.floor((((a % 360) + 360) % 360) / 90);
        const [cx, cz] = cornerCenter(inset, k);
        for (let i = 0; i <= seg; i++) {
            const ang = ((a + (90 * i) / seg) * Math.PI) / 180;
            pts.push([cx + r * Math.cos(ang), cz + r * Math.sin(ang)]);
        }
    }
    return pts;
}
const loop = (inset, seg) => { const p = pathSection(inset, 0, 270, seg); p.push(p[0]); return p; };
const arcLen = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

// The part of a closed outline from distance s0 to s1 along it (wraps past the end).
function slicePath(pts, s0, s1) {
    const total = arcLen(pts);
    const out = [];
    const at = (s) => {
        let d = ((s % total) + total) % total;
        for (let i = 1; i < pts.length; i++) {
            const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
            if (d <= seg && seg > 0) {
                const f = d / seg;
                return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
            }
            d -= seg;
        }
        return pts[pts.length - 1];
    };
    const n = Math.ceil((s1 - s0) / 1.5);
    for (let i = 0; i <= n; i++) out.push(at(s0 + ((s1 - s0) * i) / n));
    return out;
}

// strip between two polylines (a, b) at heights ya, yb; u runs along a
function stripGeometry(a, b, ya, yb, uLen = 1) {
    const pos = [], uv = [], idx = [];
    let s = 0;
    a.forEach((p, i) => {
        if (i) s += Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]);
        pos.push(p[0], ya, p[1], b[i][0], yb, b[i][1]);
        uv.push(s / uLen, 0, s / uLen, 1);
        if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
}
{
    const inner = loop(0), outer = loop(BOARD_T);
    const perim = arcLen(inner);
    rink.add(new Mesh(stripGeometry(inner, outer, RINK.H, RINK.H),
        new MeshBasicMaterial({ color: COLORS.sea, side: DoubleSide })));
    rink.add(new Mesh(stripGeometry(outer, outer, 0, RINK.H),
        new MeshBasicMaterial({ color: COLORS.deep, side: DoubleSide })));
    const glassLen = perim / Math.round(perim / GLASS_PANEL_FT); // whole panels, no half panel at the seam
    const glass = new Mesh(stripGeometry(inner, inner, RINK.H, RINK.H + GLASS_H, glassLen),
        new MeshBasicMaterial({ map: tex(drawGlass(), true), transparent: true, side: DoubleSide, depthWrite: false }));
    glass.renderOrder = 4;
    rink.add(glass);
    const glassTop = new Mesh(stripGeometry(inner, loop(0.25), RINK.H + GLASS_H, RINK.H + GLASS_H),
        new MeshBasicMaterial({ color: COLORS.pale, transparent: true, opacity: 0.55, side: DoubleSide, depthWrite: false }));
    glassTop.renderOrder = 4;
    rink.add(glassTop);
}
// Board ads: one strip centred on the far boards (what you can read), one for the rest (blank). Phones turn
// the rink on end, so they get their own pair, made the first time it is needed.
const adSets = {};
function showAds(portrait) {
    const key = portrait ? 'portrait' : 'landscape';
    if (!adSets[key]) {
        const inner = loop(0);
        const perim = arcLen(inner);
        const quarter = (Math.PI / 2) * RINK.R;
        const long = RINK.L - 2 * RINK.R, short = RINK.W - 2 * RINK.R;
        // the outline starts at the right side's near corner and runs near, left, far, right
        const centre = portrait ? perim - short / 2 : 3 * quarter + long + short + long / 2;
        const { front, spanFt } = boardAds(portrait);
        const backFt = perim - spanFt; // turned away from you: blank panels, so no name shows twice
        const strip = (names, s0, len) => {
            const path = slicePath(inner, s0, s0 + len);
            return new Mesh(stripGeometry(path, path, 0, RINK.H, arcLen(path)),
                new MeshBasicMaterial({ map: tex(drawAds(names, len, renderer.capabilities.maxTextureSize)), side: DoubleSide }));
        };
        adSets[key] = new Group();
        adSets[key].add(strip(front, centre - spanFt / 2, spanFt), strip(Array(Math.round(backFt / 14)).fill(''), centre + spanFt / 2, backFt));
        rink.add(adSets[key]);
    }
    for (const [k, g] of Object.entries(adSets)) g.visible = k === key;
}

// ---------- nets ----------
const netting = tex(drawNetting(), true);
const lamps = [];
function plane(w, h, x, y, z, ry = 0, rx = 0) {
    const g = new PlaneGeometry(w, h);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * 1.6, uv.getY(i) * h * 1.6);
    const m = new Mesh(g, new MeshBasicMaterial({ map: netting, transparent: true, opacity: 0.55, side: DoubleSide, depthWrite: false }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0, 'YXZ');
    m.renderOrder = 3;
    return m;
}
for (const side of [-1, 1]) {
    const net = new Group();
    const gx = side * GOAL.x, bx = side * (GOAL.x + GOAL.depth), mx = (gx + bx) / 2;
    const red = std(COLORS.red, { roughness: 0.35 });
    for (const z of [-GOAL.half, GOAL.half]) {
        const post = new Mesh(new CylinderGeometry(GOAL.post, GOAL.post, GOAL.height, 16), red);
        post.position.set(gx, GOAL.height / 2, z);
        net.add(post);
        const base = new Mesh(new BoxGeometry(GOAL.depth, 0.25, 0.25), std(COLORS.pale));
        base.position.set(mx, 0.12, z);
        net.add(base);
    }
    const bar = new Mesh(new CylinderGeometry(GOAL.post, GOAL.post, GOAL.half * 2, 16), red);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(gx, GOAL.height, 0);
    net.add(bar);
    const back = new Mesh(new BoxGeometry(0.25, 0.25, GOAL.half * 2), std(COLORS.pale));
    back.position.set(bx, 0.12, 0);
    net.add(back);
    net.add(
        plane(GOAL.half * 2, GOAL.height * 0.8, bx, GOAL.height * 0.4, 0, Math.PI / 2),
        plane(GOAL.depth, GOAL.height * 0.9, mx, GOAL.height * 0.45, -GOAL.half),
        plane(GOAL.depth, GOAL.height * 0.9, mx, GOAL.height * 0.45, GOAL.half),
        plane(GOAL.depth * 1.05, GOAL.half * 2, mx, GOAL.height * 0.9, 0, 0, -Math.PI / 2 + side * 0.12),
    );
    // goal lamp up on the glass behind the net
    const lamp = new Mesh(new BoxGeometry(1.6, 1.2, 3), new MeshBasicMaterial({ color: '#5a4a1a' }));
    lamp.position.set(side * (HW + BOARD_T / 2), RINK.H + GLASS_H + 0.6, 0);
    net.add(lamp);
    lamps.push(lamp);
    rink.add(net);
}

// ---------- puck (solid, no shadow) ----------
const puckMesh = new Mesh(new CylinderGeometry(PUCK_R, PUCK_R, 1, 48),
    std('#0F1E27', { roughness: 0.4, metalness: 0.12 }));
rink.add(puckMesh);

// ---------- stick (right shot), kept screen-oriented ----------
const stickG = new Group();
{
    const carbon = std('#16232C', { roughness: 0.35, metalness: 0.2 });
    const tape = std(COLORS.gold, { roughness: 0.7 });
    const heel = new Mesh(new BoxGeometry(2.7, 0.9, 0.4), carbon);
    heel.position.set(-0.95, 0.45, 0.05);
    const toe = new Mesh(new BoxGeometry(2.3, 0.9, 0.4), carbon);
    toe.position.set(1.35, 0.45, -0.22);
    toe.rotation.y = 0.24; // curve opens toward the forehand
    const tapeA = new Mesh(new BoxGeometry(1.9, 0.94, 0.44), tape);
    tapeA.position.set(-0.55, 0.45, 0.05);
    const tapeB = new Mesh(new BoxGeometry(1.4, 0.94, 0.44), tape);
    tapeB.position.set(1.05, 0.45, -0.18);
    tapeB.rotation.y = 0.24;
    // shaft rises from the heel toward the player (down-left on screen, up toward the camera)
    const shaftLen = 24;
    const dir = new Vector3(-0.55, 0.62, 0.56).normalize();
    const shaft = new Mesh(new BoxGeometry(0.42, 0.3, shaftLen), carbon);
    const start = new Vector3(-2.2, 0.6, 0.1);
    shaft.position.copy(start).addScaledVector(dir, shaftLen / 2);
    shaft.lookAt(start.clone().addScaledVector(dir, shaftLen));
    const grip = new Mesh(new BoxGeometry(0.48, 0.36, 3.2), tape);
    grip.position.copy(start).addScaledVector(dir, shaftLen - 1.6);
    grip.quaternion.copy(shaft.quaternion);
    stickG.add(heel, toe, tapeA, tapeB, shaft, grip);
}
stickG.visible = false;
rink.add(stickG);

// ---------- resurfacer ----------
const zamG = new Group();
const zamMats = [];
{
    // +x is forward. About 13 ft long and 7.8 ft wide (the conditioner is the widest part).
    const m = (c, extra = {}) => { const mat = std(c, { transparent: true, opacity: 0, ...extra }); zamMats.push(mat); return mat; };
    const box = (w, h, d, mat, x, y, z = 0) => { const b = new Mesh(new BoxGeometry(w, h, d), mat); b.position.set(x, y, z); zamG.add(b); return b; };
    const cyl = (r, h, mat, x, y, z, rx = 0) => { const c = new Mesh(new CylinderGeometry(r, r, h, 20), mat); c.position.set(x, y, z); c.rotation.x = rx; zamG.add(c); return c; };
    const teal = m(COLORS.teal), gold = m(COLORS.gold), ink = m(COLORS.ink), pale = m(COLORS.pale), sea = m(COLORS.sea);
    const tyre = m('#0F1E27', { roughness: 0.9 });
    const lamp = m('#FFF4CC', { emissive: '#FFF4CC', emissiveIntensity: 0.6 });

    // chassis, trim, bumper and wheels
    box(10.6, 2.6, 7, teal, 0.4, 1.7);
    box(10.7, 0.45, 7.1, gold, 0.4, 2.35);
    box(0.45, 0.7, 7.2, ink, 5.9, 0.95);
    for (const x of [-3.4, 3.6]) for (const z of [-3.45, 3.45]) cyl(1.1, 0.8, tyre, x, 1.1, z, Math.PI / 2);
    // headlights
    for (const z of [-2.4, 2.4]) box(0.25, 0.55, 1, lamp, 5.78, 2.1, z);
    // snow tank with a heap of shavings on top, side vents
    box(5.6, 1.8, 6.2, sea, -1.7, 3.9);
    box(5.1, 0.35, 5.6, pale, -1.7, 4.95);
    for (const x of [-3.4, -2.6, -1.8]) for (const z of [-3.12, 3.12]) box(0.25, 1.1, 0.05, pale, x, 3.8, z);
    // driver's deck: seat, driver, steering wheel, canopy on four posts, beacon
    box(3.4, 0.35, 6, ink, 3.6, 3.15);
    box(1.3, 1.5, 2.2, sea, 2.6, 4.05);
    box(0.95, 1.2, 1.3, gold, 3, 4.5);                     // driver's jacket
    box(0.75, 0.75, 0.75, ink, 3, 5.4);                    // helmet
    cyl(0.12, 1.3, ink, 4.1, 3.9, 0);                      // steering column
    cyl(0.6, 0.12, ink, 4.1, 4.6, 0);                      // steering wheel
    for (const x of [2, 5]) for (const z of [-2.8, 2.8]) box(0.22, 3, 0.22, ink, x, 4.8, z);
    box(4, 0.25, 6.3, pale, 3.5, 6.35);                    // canopy
    cyl(0.35, 0.5, gold, 3.5, 6.75, 0);                    // warning beacon
    // conditioner at the back: housing, water bar and squeegee that leave the wet lane
    box(2.2, 1.2, 7.6, gold, -6.1, 0.8);
    box(0.5, 0.35, 7.4, m(COLORS.mint), -6.95, 0.45);
    box(0.3, 0.25, 7.8, ink, -7.25, 0.18);
}
zamG.visible = false;
rink.add(zamG);

const zam = { active: false, path: null, lens: null, total: 0, s: 0, speed: 26, lastRun: -1e9, opacity: 0,
    x: 0, z: 0, vx: 0, vz: 0, dx: 1, dz: 0, prev: null };
{
    const pts = [];
    // Lap 1 hugs the boards (centre 5.6 ft in): its 7.8 ft width clears the boards and the back of each net.
    // Lap 2 (21 ft in) stays in front of the nets.
    for (const inset of [-5.6, -21]) pts.push(...loop(inset, 10));
    const lens = [0];
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    Object.assign(zam, { path: pts, lens, total: lens[lens.length - 1] });
}

// ---------- state ----------
const puck = { x: 0, z: 0, vx: 0, vz: 0 };
const stick = { x: 0, z: 10, vx: 0, vz: 0, active: false, t: 0, peak: 0, peakT: 0, pdx: 0, pdz: 0, yaw: 0 };
const keys = new Set();
let kbPlay = false;
let needsRender = true;
let lastCarve = -1e9, lastFade = 0, lastInteraction = performance.now();
let pending = null;           // puck settling in a circle
let goalState = null;         // { side, t }
let goals = Number(sessionStorage.getItem('rink-goals') || 0);
let touched = false;

// ---------- layout ----------
function layout() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const portrait = w < h * 0.9;
    rink.rotation.y = portrait ? Math.PI / 2 : 0;
    showAds(portrait);
    logo.rotation.y = stickG.rotation.y = -rink.rotation.y; // stay screen-upright
    stick.yaw = -rink.rotation.y;
    rink.updateMatrixWorld(true);

    const tilt = ((portrait ? 16 : 24) * Math.PI) / 180;
    const pts = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, RINK.H + GLASS_H])
        pts.push(rink.localToWorld(new Vector3(sx * (HW + BOARD_T), y, sz * (HH + BOARD_T))));

    const top = 1 - (2 * 84) / h, bottom = -1 + (2 * 70) / h, side = 1 - (2 * 20) / w;
    const midY = (top + bottom) / 2;
    let D = 320, tz = 0;
    const v = new Vector3();
    for (let i = 0; i < 6; i++) {
        camera.position.set(0, D * Math.cos(tilt), D * Math.sin(tilt) + tz);
        camera.lookAt(0, 0, tz);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of pts) {
            v.copy(p).project(camera);
            minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
            minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
        }
        const k = Math.max((maxX - minX) / 2 / side, (maxY - minY) / (top - bottom));
        tz -= ((maxY + minY) / 2 - midY) * D * Math.tan(((FOV / 2) * Math.PI) / 180);
        D *= k;
    }
    placeSpots();
    needsRender = true;
}

function screenOf(x, z, y = 0) {
    const v = rink.localToWorld(new Vector3(x, y, z)).project(camera);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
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
function placeSpots() {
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
const ndc = new Vector2(), ray = new Raycaster(), floor = new Plane(new Vector3(0, 1, 0), 0), hit = new Vector3();
function toRink(cx, cy) {
    ndc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(floor, hit)) return null;
    const l = rink.worldToLocal(hit.clone());
    return { x: l.x, z: l.z };
}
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
    stickG.visible = true;
    stickG.position.set(p.x, 0, p.z);
    lastInteraction = now;
    needsRender = true;
}
function onPointerMove(e) {
    if (reduced) return;
    const p = toRink(e.clientX, e.clientY);
    if (!p || !onIce(p.x, p.z, 1)) { if (!kbPlay) dropStick(); return; }
    moveStick(p, performance.now());
}
function dropStick() {
    if (!stick.active) return;
    stick.active = false;
    stickG.visible = false;
    needsRender = true;
}
window.addEventListener('pointermove', onPointerMove);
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
});
play?.addEventListener('keyup', (e) => keys.delete(e.key));

function keyboardSkate(dt, now) {
    if (!kbPlay) return;
    const sx = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    const sz = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
    if (!sx && !sz) { stick.vx = stick.vz = 0; return; }
    // screen directions → rink space (the rink is rotated on phones)
    const th = rink.rotation.y, c = Math.cos(th), s = Math.sin(th);
    const n = Math.hypot(sx, sz);
    const lx = (sx * c - sz * s) / n, lz = (sx * s + sz * c) / n;
    const next = { x: stick.x + lx * KB_SPEED * dt, z: stick.z + lz * KB_SPEED * dt };
    if (!onIce(next.x, next.z, 3)) return;
    carveSkate(stick, next);
    stick.vx = lx * KB_SPEED; stick.vz = lz * KB_SPEED;
    stick.x = next.x; stick.z = next.z; stick.t = now;
    stickG.position.set(stick.x, 0, stick.z);
    needsRender = true;
}
function shoot() {
    const dx = puck.x - stick.x, dz = puck.z - stick.z, d = Math.hypot(dx, dz);
    if (d > 10) { setChip('Skate closer to the puck'); return; }
    const power = 75;
    puck.vx += (dx / (d || 1)) * power;
    puck.vz += (dz / (d || 1)) * power;
    firstTouch();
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
    marked();
}
function marked() { trailTex.needsUpdate = true; lastCarve = performance.now(); }
function fadeTrail(now) {
    if (now - lastCarve > 14000 || now - lastFade < 100) return false;
    lastFade = now;
    tctx.globalCompositeOperation = 'destination-out';
    tctx.fillStyle = 'rgba(0,0,0,0.045)';
    tctx.fillRect(0, 0, trail.width, trail.height);
    tctx.globalCompositeOperation = 'source-over';
    trailTex.needsUpdate = true;
    return true;
}

// ---------- resurfacer ----------
function startResurfacer(now) {
    Object.assign(zam, { active: true, s: 0, prev: null, startT: now });
    zamG.visible = true;
}
function endResurfacer(now) {
    zam.active = false;
    zam.lastRun = now;
    zam.vx = zam.vz = 0;
    zamG.visible = false;
    zamMats.forEach((m) => { m.opacity = 0; });
}
function updateResurfacer(dt, now) {
    if (!zam.active) return false;
    zam.s += zam.speed * dt;
    if (zam.s >= zam.total) { endResurfacer(now); needsRender = true; return true; }
    let i = 1;
    while (i < zam.lens.length - 1 && zam.lens[i] < zam.s) i++;
    const [ax, az] = zam.path[i - 1], [bx, bz] = zam.path[i];
    const t = (zam.s - zam.lens[i - 1]) / (zam.lens[i] - zam.lens[i - 1] || 1);
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const sl = Math.hypot(bx - ax, bz - az) || 1;
    const tdx = (bx - ax) / sl, tdz = (bz - az) / sl;
    zam.dx += (tdx - zam.dx) * Math.min(1, dt * 6);
    zam.dz += (tdz - zam.dz) * Math.min(1, dt * 6);
    zam.vx = tdx * zam.speed; zam.vz = tdz * zam.speed;
    zam.x = x; zam.z = z;
    zamG.position.set(x, 0, z);
    zamG.rotation.y = Math.atan2(-zam.dz, zam.dx);
    // fade in for the first second, out for the last
    const o = Math.min(1, zam.s / 26, (zam.total - zam.s) / 26);
    zamMats.forEach((m) => { m.opacity = o; m.transparent = o < 1; });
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
        tctx.lineWidth = 1;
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
    if (reduced) return false;
    keyboardSkate(dt, now);
    // a cursor that has stopped has no speed; a hard stop throws snow
    if (!kbPlay && now - stick.t > 60) {
        if (stick.peak > 70 && now - stick.peakT < 200) spray(stick.x, stick.z, stick.pdx, stick.pdz);
        stick.peak = 0;
        stick.vx *= 0.5; stick.vz *= 0.5;
    }
    const zamMoving = updateResurfacer(dt, now);

    const SUB = 4, h = dt / SUB;
    const friction = 0.42;
    for (let i = 0; i < SUB; i++) {
        puck.x += puck.vx * h;
        puck.z += puck.vz * h;

        if (stick.active) {
            const [[ax, az], [bx, bz]] = bladeSegment();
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

        const decay = Math.exp(-friction * h);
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
        lamps.forEach((l, i) => l.material.color.set(on && (i === (goalState.side < 0 ? 0 : 1)) ? COLORS.gold : '#5a4a1a'));
        if (t > 2000) {
            goalState = null;
            root.classList.remove('goal');
            Object.assign(puck, { x: 0, z: 0, vx: 0, vz: 0 }); // back to centre ice
            setChip('');
        }
        needsRender = true;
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
const NAMES = { portfolio: 'Portfolio', resume: 'Resume', music: 'Music', contact: 'Contact' };
function checkSpots(now, speed) {
    const spot = SPOTS.find((s) => Math.hypot(puck.x - s.x, puck.z - s.z) < SPOT_R - PUCK_R);
    for (const s of SPOTS) spotEls.get(s.id)?.classList.toggle('has-puck', spot === s);
    if (!spot || speed > 3) {
        if (pending && !pending.done) setChip('');
        if (!spot) pending = null;
        else if (pending) pending.at = now;
        return;
    }
    if (!pending || pending.id !== spot.id) { pending = { id: spot.id, at: now, done: false }; return; }
    if (pending.done || now - pending.at < 250) return;
    const el = spotEls.get(spot.id);
    pending.done = true;
    if (!el?.href) { setChip(`${NAMES[spot.id]} page is coming soon`); return; }
    setChip(`Opening ${NAMES[spot.id]}…`);
    setTimeout(() => { if (pending?.id === spot.id) leaveTo(el.href); }, 450);
}

function setChip(text) {
    chip.textContent = text || chip.dataset.hint || '';
    chip.classList.toggle('is-message', !!text);
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    if (!reduced && !zam.active && !goalState && !document.hidden
        && now - lastInteraction > IDLE_MS && now - zam.lastRun > 45000) startResurfacer(now);
    const moving = step(dt, now);
    const faded = fadeTrail(now);
    if (moving || faded || needsRender || kbPlay) {
        puckMesh.position.set(puck.x, 0.5, puck.z);
        renderer.render(scene, camera);
        needsRender = false;
    }
    requestAnimationFrame(frame);
}

window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    // back from another page: reset the puck
    Object.assign(puck, { x: 0, z: 0, vx: 0, vz: 0 });
    pending = null;
    setChip('');
    layout();
});

const coarse = matchMedia('(pointer: coarse)').matches;
function hintText() {
    if (reduced) return 'Pick a faceoff circle to open a page';
    return coarse ? 'Drag to skate · Push the puck into a circle' : 'Skate with your stick · Shoot the puck into a circle, or score';
}
applyMotion();
applySound();
setChip('');
window.addEventListener('resize', layout);
layout();
root.classList.add('rink-ready');
requestAnimationFrame(frame);

// ?debug exposes internals for testing in the console
if (new URLSearchParams(location.search).has('debug')) {
    window.__rink = { puck, stick, zam, layout, screenOf, startResurfacer: () => startResurfacer(performance.now()), goals: () => goals };
}
