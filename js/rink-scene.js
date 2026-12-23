// Draws the rink with plain WebGL2: about 15 draw calls, only when rink.js asks for a frame.
// Everything is in feet. Fixed parts are baked into a few buffers; the puck, stick and resurfacer
// each move with one (x, z, turn). Units and artwork come from rink-art.js.

import { hex, context, program, vertexArray, anisotropy, pixelRatio } from './gl.js';
import {
    RINK, HW, HH, COLORS, GOAL, GLASS_PANEL_FT, drawIce, boardAds, drawAds, drawLogo, drawGlass, drawCrowd, drawNetting,
} from './rink-art.js';

export const FOV = 32;
export const BOARD_T = 1.2;   // board thickness
export const GLASS_H = 5;     // glass above the boards
const NEAR = 10, FAR = 3000;

// ---------- shaders ----------
const PLACE = /* glsl */ `
uniform mat4 uView;
uniform vec2 uRink;  // cos, sin of the rink's turn (90° on phones)
uniform vec4 uAt;    // x, z, cos, sin of this part inside the rink
vec3 turn(vec3 p, vec2 a) { return vec3(p.x * a.x + p.z * a.y, p.y, p.z * a.x - p.x * a.y); }
vec3 place(vec3 p) { return turn(turn(p, uAt.zw) + vec3(uAt.x, 0.0, uAt.y), uRink); }`;

// flat artwork: a texture times a colour
const FLAT = [`${PLACE}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
out vec2 vUv;
void main() { vUv = aUv; gl_Position = uView * vec4(place(aPos), 1.0); }`, `
uniform sampler2D uTex;
uniform vec4 uColor;
in vec2 vUv;
out vec4 color;
void main() { color = texture(uTex, vUv) * uColor; }`];

// solid parts: one sun plus sky/ice bounce light, with a soft highlight (GGX)
const SOLID = [`${PLACE}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec3 aMat;  // roughness, metalness, glow
out vec3 vPos, vNormal;
flat out vec3 vColor, vMat;
void main() {
    vPos = place(aPos);
    vNormal = turn(turn(aNormal, uAt.zw), uRink);
    vColor = aColor;
    vMat = aMat;
    gl_Position = uView * vec4(vPos, 1.0);
}`, `
uniform vec3 uEye, uSun, uSky, uGround;
uniform float uAlpha;
in vec3 vPos, vNormal;
flat in vec3 vColor, vMat;
out vec4 color;
void main() {
    vec3 N = normalize(vNormal), V = normalize(uEye - vPos), H = normalize(uSun + V);
    float nl = max(dot(N, uSun), 0.0), nv = max(dot(N, V), 0.0), nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0);
    float a2 = pow(vMat.x, 4.0), k = nh * nh * (a2 - 1.0) + 1.0;
    float spec = a2 / (3.14159 * k * k) * 0.5 / max(nl * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * nl * nl), 1e-4);
    vec3 F0 = mix(vec3(0.04), vColor, vMat.y);
    vec3 F = F0 + (1.0 - F0) * exp2((-5.55473 * vh - 6.98316) * vh);
    vec3 around = mix(uGround, uSky, 0.5 * N.y + 0.5);
    vec3 c = (vColor * (1.0 - vMat.y) * (around + 1.5 * nl) + F0 * 0.85 * around) / 3.14159 + 1.5 * nl * F * spec + vColor * vMat.z;
    color = vec4(mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), uAlpha);
}`];

const linear = (h) => hex(h).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));

// ---------- outlines (rounded rectangle, starting at the right side's near corner) ----------
export function loop(inset, seg = 18) {
    const hw = HW + inset, hh = HH + inset, r = RINK.R + inset;
    const pts = [];
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sz], k) => {
        for (let i = 0; i <= seg; i++) {
            const a = ((k + i / seg) * Math.PI) / 2;
            pts.push([sx * (hw - r) + r * Math.cos(a), sz * (hh - r) + r * Math.sin(a)]);
        }
    });
    pts.push(pts[0]);
    return pts;
}
export function lengths(pts) { // distance from the start to each point
    const out = [0];
    for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return out;
}
// The part of a closed outline from s0 to s1 along it (wraps past the end).
function slice(pts, s0, s1) {
    const lens = lengths(pts), total = lens[lens.length - 1];
    const n = Math.ceil((s1 - s0) / 1.5);
    return Array.from({ length: n + 1 }, (_, j) => {
        const d = (((s0 + ((s1 - s0) * j) / n) % total) + total) % total;
        let i = 1;
        while (i < pts.length - 1 && lens[i] < d) i++;
        const f = (d - lens[i - 1]) / (lens[i] - lens[i - 1] || 1), a = pts[i - 1], b = pts[i];
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    });
}

// ---------- flat shapes: x, y, z, u, v ----------
const corners = (a, b, c, d) => [...a, ...b, ...c, ...b, ...d, ...c]; // two triangles
const floor = (w, d, y) => corners( // lies on the ice
    [-w / 2, y, -d / 2, 0, 0], [w / 2, y, -d / 2, 1, 0], [-w / 2, y, d / 2, 0, 1], [w / 2, y, d / 2, 1, 1]);
function strip(a, b, ya, yb, uLen = 1) { // between two outlines; u runs along the first
    const lens = lengths(a), out = [];
    for (let i = 1; i < a.length; i++) {
        const u0 = lens[i - 1] / uLen, u1 = lens[i] / uLen;
        out.push(...corners([a[i - 1][0], ya, a[i - 1][1], u0, 1], [b[i - 1][0], yb, b[i - 1][1], u0, 0],
            [a[i][0], ya, a[i][1], u1, 1], [b[i][0], yb, b[i][1], u1, 0]));
    }
    return out;
}
function panel(w, h, [x, y, z], X, Y) { // netting: w along X, h along Y, 1.6 repeats per foot
    const at = (u, v) => [0, 1, 2].map((i) => [x, y, z][i] + X[i] * w * (u - 0.5) + Y[i] * h * (v - 0.5)).concat(u * w * 1.6, v * h * 1.6);
    return corners(at(0, 0), at(1, 0), at(0, 1), at(1, 1));
}

// ---------- solid shapes: position, normal, colour, material ----------
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const LYING = [[1, 0, 0], [0, 0, 1], [0, -1, 0]]; // a cylinder along z
const yaw = (a) => [[Math.cos(a), 0, -Math.sin(a)], [0, 1, 0], [Math.sin(a), 0, Math.cos(a)]];
const mat = (color, rough = 0.5, metal = 0.05, glow = 0) => [...linear(color), rough, metal, glow];

class Solid {
    data = [];
    vertex(p, n, m, at, B) {
        for (const v of [p, n]) for (let i = 0; i < 3; i++) {
            this.data.push(B[0][i] * v[0] + B[1][i] * v[1] + B[2][i] * v[2] + (v === p ? at[i] : 0));
        }
        this.data.push(...m);
    }
    box(w, h, d, m, x, y, z = 0, B = AXES) {
        const half = [w / 2, h / 2, d / 2];
        for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
            const n = [0, 0, 0];
            n[a] = s;
            for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1], [-1, 1]]) {
                const p = [0, 0, 0];
                p[a] = s * half[a];
                p[(a + 1) % 3] = i * half[(a + 1) % 3];
                p[(a + 2) % 3] = j * half[(a + 2) % 3];
                this.vertex(p, n, m, [x, y, z], B);
            }
        }
        return this;
    }
    cylinder(r, h, m, x, y, z, seg = 20, B = AXES) {
        const at = [x, y, z];
        for (let i = 0; i < seg; i++) {
            const [a, b] = [i, i + 1].map((k) => { const t = (k / seg) * Math.PI * 2; return [Math.cos(t), 0, Math.sin(t)]; });
            const side = (n, y1) => this.vertex([n[0] * r, y1, n[2] * r], n, m, at, B);
            side(a, -h / 2); side(b, -h / 2); side(a, h / 2);
            side(b, -h / 2); side(b, h / 2); side(a, h / 2);
            for (const s of [-1, 1]) for (const p of [[0, 0, 0], a, b]) this.vertex([p[0] * r, (s * h) / 2, p[2] * r], [0, s, 0], m, at, B);
        }
        return this;
    }
}

function buildNets() {
    const red = mat(COLORS.red, 0.35), pale = mat(COLORS.pale);
    const metal = new Solid(), mesh = [];
    const { x: gx0, half, depth, height, post } = GOAL;
    for (const side of [-1, 1]) {
        const gx = side * gx0, bx = side * (gx0 + depth), mx = (gx + bx) / 2;
        for (const z of [-half, half]) {
            metal.cylinder(post, height, red, gx, height / 2, z, 16).box(depth, 0.25, 0.25, pale, mx, 0.12, z);
            mesh.push(...panel(depth, height * 0.9, [mx, height * 0.45, z], AXES[0], AXES[1]));
        }
        metal.cylinder(post, half * 2, red, gx, height, 0, 16, LYING).box(0.25, 0.25, half * 2, pale, bx, 0.12, 0);
        mesh.push(...panel(half * 2, height * 0.8, [bx, height * 0.4, 0], AXES[2], AXES[1]));
        const a = -Math.PI / 2 + side * 0.12; // the roof slopes a little
        mesh.push(...panel(depth * 1.05, half * 2, [mx, height * 0.9, 0], AXES[0], [0, Math.cos(a), Math.sin(a)]));
    }
    return { metal: metal.data, mesh };
}

function buildStick() { // right shot: blade, tape, and a shaft rising toward the player
    const carbon = mat('#16232C', 0.35, 0.2), tape = mat(COLORS.gold, 0.7), toe = yaw(0.24);
    const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dir = unit([-0.55, 0.62, 0.56]), X = unit(cross([0, 1, 0], dir)), B = [X, cross(dir, X), dir];
    const along = (d) => [-2.2, 0.6, 0.1].map((c, i) => c + dir[i] * d);
    return new Solid()
        .box(2.7, 0.9, 0.4, carbon, -0.95, 0.45, 0.05).box(2.3, 0.9, 0.4, carbon, 1.35, 0.45, -0.22, toe)
        .box(1.9, 0.94, 0.44, tape, -0.55, 0.45, 0.05).box(1.4, 0.94, 0.44, tape, 1.05, 0.45, -0.18, toe)
        .box(0.42, 0.3, 24, carbon, ...along(12), B).box(0.48, 0.36, 3.2, tape, ...along(22.4), B).data;
}

function buildResurfacer() { // +x is forward. About 13 ft long and 7.8 ft wide (the conditioner is the widest part).
    const [teal, gold, ink, pale, sea, mint] = ['teal', 'gold', 'ink', 'pale', 'sea', 'mint'].map((c) => mat(COLORS[c]));
    const tyre = mat('#0F1E27', 0.9), lamp = mat('#FFF4CC', 0.5, 0.05, 0.6);
    const s = new Solid();
    // chassis, trim, bumper, wheels and headlights
    s.box(10.6, 2.6, 7, teal, 0.4, 1.7).box(10.7, 0.45, 7.1, gold, 0.4, 2.35).box(0.45, 0.7, 7.2, ink, 5.9, 0.95);
    for (const x of [-3.4, 3.6]) for (const z of [-3.45, 3.45]) s.cylinder(1.1, 0.8, tyre, x, 1.1, z, 20, LYING);
    for (const z of [-2.4, 2.4]) s.box(0.25, 0.55, 1, lamp, 5.78, 2.1, z);
    // snow tank with a heap of shavings on top, side vents
    s.box(5.6, 1.8, 6.2, sea, -1.7, 3.9).box(5.1, 0.35, 5.6, pale, -1.7, 4.95);
    for (const x of [-3.4, -2.6, -1.8]) for (const z of [-3.12, 3.12]) s.box(0.25, 1.1, 0.05, pale, x, 3.8, z);
    // driver's deck: seat, jacket, helmet, steering wheel, canopy on four posts, beacon
    s.box(3.4, 0.35, 6, ink, 3.6, 3.15).box(1.3, 1.5, 2.2, sea, 2.6, 4.05).box(0.95, 1.2, 1.3, gold, 3, 4.5).box(0.75, 0.75, 0.75, ink, 3, 5.4);
    s.cylinder(0.12, 1.3, ink, 4.1, 3.9, 0).cylinder(0.6, 0.12, ink, 4.1, 4.6, 0);
    for (const x of [2, 5]) for (const z of [-2.8, 2.8]) s.box(0.22, 3, 0.22, ink, x, 4.8, z);
    s.box(4, 0.25, 6.3, pale, 3.5, 6.35).cylinder(0.35, 0.5, gold, 3.5, 6.75, 0);
    // conditioner at the back: housing, water bar and squeegee that leave the wet lane
    return s.box(2.2, 1.2, 7.6, gold, -6.1, 0.8).box(0.5, 0.35, 7.4, mint, -6.95, 0.45).box(0.3, 0.25, 7.8, ink, -7.25, 0.18).data;
}

// ---------- scene ----------
export function createScene(canvas, trail, puckR) {
    const gl = context(canvas, { antialias: true, alpha: true });
    const flat = program(gl, ...FLAT), solid = program(gl, ...SOLID);
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);

    function texture(source, { repeat = false, mips = true } = {}) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        if (mips) { gl.generateMipmap(gl.TEXTURE_2D); anisotropy(gl, gl.TEXTURE_2D, 16); }
        return t;
    }
    const white = texture(new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1), { mips: false });
    const art = (data, tex = white, color = [1, 1, 1, 1]) => ({ ...vertexArray(gl, data, [3, 2]), tex, color });
    const part = (data) => vertexArray(gl, data, [3, 3, 3, 3]);

    // boards, glass, lamps
    const inner = loop(0), outer = loop(BOARD_T);
    const perim = lengths(inner).at(-1);
    const boardTop = art(strip(inner, outer, RINK.H, RINK.H), white, [...hex(COLORS.sea), 1]);
    const boardBack = art(strip(outer, outer, 0, RINK.H), white, [...hex(COLORS.deep), 1]);
    const glassLen = perim / Math.round(perim / GLASS_PANEL_FT); // whole panels, no half panel at the seam
    const glass = art(strip(inner, inner, RINK.H, RINK.H + GLASS_H, glassLen), texture(drawGlass(), { repeat: true }));
    const glassTop = art(strip(inner, loop(0.25), RINK.H + GLASS_H, RINK.H + GLASS_H), white, [...hex(COLORS.pale), 0.55]);
    const LAMP_OFF = [...hex('#5a4a1a'), 1], LAMP_ON = [...hex(COLORS.gold), 1];
    const lamps = [-1, 1].map((side) => {
        const box = new Solid().box(1.6, 1.2, 3, [0, 0, 0, 0, 0, 0], side * (HW + BOARD_T / 2), RINK.H + GLASS_H + 0.6).data;
        const flatBox = [];
        for (let i = 0; i < box.length; i += 12) flatBox.push(box[i], box[i + 1], box[i + 2], 0, 0);
        return art(flatBox);
    });

    // ice, from the bottom up
    const crowd = art(floor(RINK.L * 2.6, RINK.W * 4.2, -0.4), texture(drawCrowd()));
    const ice = art(floor(RINK.L, RINK.W, 0), texture(drawIce()));
    const logo = art(floor(30, 30, 0.015), texture(drawLogo()));
    const marks = art(floor(RINK.L, RINK.W, 0.02), texture(trail, { mips: false }));

    const nets = buildNets();
    const netMetal = part(nets.metal);
    const netMesh = art(nets.mesh, texture(drawNetting(), { repeat: true }), [1, 1, 1, 0.55]);
    const puck = part(new Solid().cylinder(puckR, 1, mat('#0F1E27', 0.4, 0.12), 0, 0.5, 0, 48).data);
    const stick = part(buildStick());
    const zam = part(buildResurfacer());

    // Board ads: one strip centred on the far boards (what you can read), one for the rest (blank). Phones turn
    // the rink on end, so they get their own pair, made the first time it is needed.
    const adSets = {};
    function ads(portrait) {
        return (adSets[portrait] ??= (() => {
            const quarter = (Math.PI / 2) * RINK.R;
            const long = RINK.L - 2 * RINK.R, short = RINK.W - 2 * RINK.R;
            // the outline runs near, left, far, right
            const centre = portrait ? perim - short / 2 : 3 * quarter + long + short + long / 2;
            const { front, spanFt } = boardAds(portrait);
            const backFt = perim - spanFt; // turned away from you: blank panels, so no name shows twice
            return [[front, centre - spanFt / 2, spanFt], [Array(Math.round(backFt / 14)).fill(''), centre + spanFt / 2, backFt]].map(([names, s0, len]) => {
                const path = slice(inner, s0, s0 + len);
                return art(strip(path, path, 0, RINK.H, lengths(path).at(-1)), texture(drawAds(names, len, maxTex)));
            });
        })());
    }

    // ---------- camera: straight on, tilted back by `tilt`, always looking at the ice ----------
    const cam = { aspect: 1, c: 1, s: 0, y: 100, z: 0, turn: [1, 0], portrait: false };
    const F = 1 / Math.tan((FOV * Math.PI) / 360);
    const view = new Float32Array(16);

    function look(dist, tz, tilt) {
        cam.c = Math.cos(tilt); cam.s = Math.sin(tilt);
        cam.y = dist * cam.c; cam.z = dist * cam.s + tz;
    }
    // rink point → −1…1 screen coordinates
    function project(x, z, y = 0) {
        const [c, s] = cam.turn;
        const wx = x * c + z * s, dz = z * c - x * s - cam.z, dy = y - cam.y;
        const depth = -dy * cam.c - dz * cam.s;
        return { x: (wx * F) / cam.aspect / depth, y: ((dy * cam.s - dz * cam.c) * F) / depth };
    }
    // …and back: the point on the ice under a screen coordinate
    function unproject(nx, ny) {
        const up = ny / F, dy = up * cam.s - cam.c, dz = -up * cam.c - cam.s;
        if (dy >= 0) return null;
        const t = -cam.y / dy, [c, s] = cam.turn;
        const wx = ((nx * cam.aspect) / F) * t, wz = cam.z + dz * t;
        return { x: wx * c - wz * s, z: wx * s + wz * c };
    }
    function resize(w, h, portrait) {
        const dpr = pixelRatio();
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        gl.viewport(0, 0, canvas.width, canvas.height);
        Object.assign(cam, { aspect: w / h, portrait, turn: portrait ? [0, 1] : [1, 0] });
    }

    // ---------- draw ----------
    let current = null, bound = null;
    const STILL = [0, 0, 1, 0];
    function use(p, item, at) {
        if (current !== p) { gl.useProgram(p.id); current = p; }
        gl.uniform4fv(p.u.uAt, at);
        gl.bindVertexArray(item.vao);
    }
    function paint(item, at = STILL, color = item.color) {
        use(flat, item, at);
        if (bound !== item.tex) { gl.bindTexture(gl.TEXTURE_2D, item.tex); bound = item.tex; }
        gl.uniform4fv(flat.u.uColor, color);
        gl.drawArrays(gl.TRIANGLES, 0, item.count);
    }
    function shade(item, at = STILL, alpha = 1) {
        use(solid, item, at);
        gl.uniform1f(solid.u.uAlpha, alpha);
        gl.drawArrays(gl.TRIANGLES, 0, item.count);
    }

    const len = Math.hypot(40, 120, 60);
    gl.useProgram(solid.id);
    gl.uniform3f(solid.u.uSun, -40 / len, 120 / len, 60 / len);
    gl.uniform3fv(solid.u.uSky, linear(COLORS.pale).map((c) => c * 1.6));
    gl.uniform3fv(solid.u.uGround, linear(COLORS.sea).map((c) => c * 1.6));
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Call after resize() + look().
    function applyCamera() {
        const { c, s, y, z, aspect } = cam;
        const A = (FAR + NEAR) / (FAR - NEAR), w0 = c * y + s * z;
        view.set([F / aspect, 0, 0, 0, 0, F * s, -c * A, -c, 0, -F * c, -s * A, -s,
            0, -F * (y * s - z * c), A * w0 - (2 * FAR * NEAR) / (FAR - NEAR), w0]);
        for (const p of [flat, solid]) {
            gl.useProgram(p.id);
            gl.uniformMatrix4fv(p.u.uView, false, view);
            gl.uniform2fv(p.u.uRink, cam.turn);
        }
        gl.uniform3f(solid.u.uEye, 0, y, z);
        current = solid;
    }

    // s: { puck, stick, zam, lamp, marks, marksChanged }
    function draw(s) {
        const upright = [0, 0, cam.turn[0], -cam.turn[1]]; // turned back, so it faces the screen
        if (s.marksChanged) {
            gl.bindTexture(gl.TEXTURE_2D, (bound = marks.tex));
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, trail);
        }
        gl.depthMask(true);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        gl.disable(gl.BLEND);
        shade(netMetal);
        if (s.puck) shade(puck, [s.puck.x, s.puck.z, 1, 0]);
        if (s.stick) shade(stick, [s.stick.x, s.stick.z, upright[2], upright[3]]);
        if (s.zam && s.zam.opacity >= 1) drawZam(s.zam);
        paint(boardTop);
        paint(boardBack);
        ads(cam.portrait).forEach((a) => paint(a));
        lamps.forEach((l, i) => paint(l, STILL, s.lamp === i ? LAMP_ON : LAMP_OFF));

        gl.enable(gl.BLEND);
        gl.depthMask(false);
        paint(crowd);
        paint(ice);
        paint(logo, upright);
        if (s.marks) paint(marks);
        if (s.zam && s.zam.opacity < 1) {
            // fading: depth first, so you never see its insides
            gl.depthMask(true);
            gl.colorMask(false, false, false, false);
            drawZam(s.zam);
            gl.colorMask(true, true, true, true);
            drawZam(s.zam);
            gl.depthMask(false);
        }
        paint(netMesh);
        paint(glass);
        paint(glassTop);
    }
    const drawZam = (z) => { const l = Math.hypot(z.dx, z.dz) || 1; shade(zam, [z.x, z.z, z.dx / l, -z.dz / l], z.opacity); };

    return { resize, look, project, unproject, applyCamera, draw };
}
