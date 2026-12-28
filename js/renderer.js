// Curved, infinite WebGL wall. Reads shared state; never writes it (except offset rescale on resize).
//
// Projection: a tile at distance d (px) from the curve centre is drawn at d / w,
// with w = sqrt(1 + K·|d|²). Far tiles squeeze toward a circle that sits outside the
// screen, which gives a dome look and never folds over. The inverse is exact, so
// picking is plain arithmetic (see pick()).

import { hex, context, program, anisotropy, pixelRatio } from './gl.js';
import { FACE_W, FACE_H, loadPictures, paintCard } from './tiles.js';

export const K_BASE = 0.42;    // resting curvature (dimensionless, < 1)
export const K_MAX = 0.72;     // curvature at fast drags (full motion only)
export const TILT_MAX = 0.025; // parallax shift of the curve centre, as a fraction of width
const SEGMENTS = 8;            // quad subdivisions so tile edges bend with the curve
const FADE_MS = 700;           // each picture's fade-in
const FADE_GAP = 90;           // between one picture starting and the next
const LEVELS = Math.floor(Math.log2(FACE_W)) + 1; // mipmaps per face
const ASPECT = 10 / 16;        // tile height / width (same as the faces in tiles.js)

const vertex = /* glsl */ `
layout(location = 0) in vec2 position;
layout(location = 1) in vec2 aCell;

uniform vec2 uRes, uOffset, uBase, uTile, uTilt;
uniform float uK, uDiag2, uZoom, uCount, uStep;
uniform vec3 uFocus, uHover, uLifted;
uniform float uShown[COUNT];

out vec2 vUv;
out vec2 vLocal;
flat out float vFace;
flat out float vShown;
out float vFocus;
out float vHover;
out float vLifted;
out float vShade;

void main() {
    vec2 cell = uBase + aCell;
    vec2 center = (cell + 0.5) * uTile; // tiles touch: one cell = one tile

    vFocus = uFocus.z * (1.0 - step(0.5, distance(cell, uFocus.xy)));
    vHover = uHover.z * (1.0 - step(0.5, distance(cell, uHover.xy)));

    vLifted = uLifted.z * (1.0 - step(0.5, distance(cell, uLifted.xy)));

    vec2 local = (position - 0.5) * uTile;  // px from tile centre
    vLocal = local;

    vec2 rel = center + local + uOffset; // px from screen centre, y down
    vec2 d = rel - uTilt;
    float r2 = dot(d, d) / uDiag2;
    float w = sqrt(1.0 + uK * r2);
    vShade = clamp(r2 * 0.55, 0.0, 1.0);

    vec2 toNdc = vec2(2.0, -2.0) / uRes;
    gl_Position = vec4(uTilt * toNdc * w + d * toNdc, 0.0, w);

    // which project lives in this cell (see indexAt): one texture layer each
    vFace = floor(mod(cell.x + cell.y * uStep, uCount) + 0.5);
    if (vFace >= uCount) vFace = 0.0; // float mod can land on uCount itself
    vShown = uShown[int(vFace)];
    vUv = local / uTile / (1.0 + uZoom * vHover) + 0.5; // hover zooms the picture inside its tile
}`;

const fragment = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uFaces, uCards;
uniform vec2 uTile;
uniform float uDim;
uniform vec3 uDeep, uPale, uInk, uGold;

in vec2 vUv;
in vec2 vLocal;
flat in float vFace;
flat in float vShown;
in float vFocus;
in float vHover;
in float vLifted;
in float vShade;
out vec4 fragColor;

void main() {
    // px in from the tile's nearest edge
    vec2 q = uTile * 0.5 - abs(vLocal);
    float e = min(q.x, q.y);
    float aa = max(fwidth(e), 0.75);

    vec3 at = vec3(vUv, vFace);
    vec3 col = mix(texture(uCards, at).rgb, texture(uFaces, at).rgb, vShown); // picture fades in over its card
    col *= 1.0 + 0.12 * vHover;
    // hairline where tiles meet; turns gold and a little thicker on hover
    float line = 1.0 - smoothstep(-aa, aa, e - mix(1.0, 3.0, vHover));
    col = mix(col, mix(uDeep, uGold, vHover), line);
    col = mix(col, uDeep, vShade * 0.7 * (1.0 - 0.5 * vHover)); // fade toward the rim

    col = mix(col, uInk, vLifted); // its pop-up is open: the tile has left an empty slot

    // keyboard focus ring, just inside the tile: pale band edged in ink, readable on any picture
    float band = 1.0 - smoothstep(-aa, aa, e - 9.0);
    float pale = smoothstep(-aa, aa, e - 2.5) - smoothstep(-aa, aa, e - 6.5);
    col = mix(col, mix(uInk, uPale, pale), band * vFocus);

    fragColor = vec4(col * uDim, 1.0);
}`;

export class Wall {
    // onChange: a tile's picture arrived or the GPU came back, so the wall needs a redraw
    // onLost: the browser took the GPU away (common on phones after switching apps)
    constructor(canvas, { entries, step, onChange, onLost }) {
        this.canvas = canvas;
        this.entries = entries;
        this.count = entries.length;
        this.step = step;
        this.layout = null;
        this.lost = false;
        this.paints = []; // per tile: repaints its picture face, once the picture has loaded

        const half = document.createElement('canvas');
        half.width = FACE_W / 2;
        half.height = FACE_H / 2;
        this.half = half.getContext('2d', { willReadFrequently: true });
        this.half.globalCompositeOperation = 'copy';

        this.gl = context(canvas, { antialias: true, alpha: false, depth: false });
        this.setup();
        loadPictures(entries, (i, paint) => {
            this.paints[i] = paint;
            this.waiting.push({ i, paint });
            onChange();
        });

        canvas.addEventListener('webglcontextlost', (e) => {
            e.preventDefault(); // asks the browser to give it back
            this.lost = true;
            onLost();
        });
        canvas.addEventListener('webglcontextrestored', () => {
            this.lost = false;
            this.setup();
            this.resize();
            onChange();
        });
    }

    // Everything that lives on the GPU. Runs again if the browser takes the GPU away and returns it.
    setup() {
        const { gl, entries } = this;
        const { id, u } = program(gl, vertex.replace('COUNT', this.count), fragment);
        this.u = u;
        gl.useProgram(id); // the only program, buffer set and texture: bound once, for good
        gl.uniform1f(u.uCount, this.count);
        gl.uniform1f(u.uStep, this.step);
        gl.uniform3fv(u.uDeep, hex('#1B3644'));
        gl.uniform3fv(u.uPale, hex('#E3EEE4'));
        gl.uniform3fv(u.uInk, hex('#13293A'));
        gl.uniform3fv(u.uGold, hex('#F8B500'));

        // One texture layer per face, so a picture that loads replaces only its own layer. Until
        // then the tile shows its card (title and tools), kept in a second texture to fade from.
        this.cards = this.makeFaces(1);
        this.pictures = this.makeFaces(0);
        gl.uniform1i(u.uCards, 1);
        this.shown = new Float32Array(this.count); // per tile: 0 = card, 1 = picture
        this.fading = [];                          // { i, t0 }
        this.nextAt = 0;
        entries.forEach((el, i) => {
            const card = paintCard(el);
            this.upload(1, i, card);
            if (!el.dataset.tile) { this.upload(0, i, card); this.shown[i] = 1; } // no picture: the card stays
        });
        gl.uniform1fv(u['uShown[0]'], this.shown);
        // pictures that have loaded but not appeared yet (after a restart: all that had loaded)
        this.waiting = this.paints.map((paint, i) => ({ i, paint })).filter(Boolean);

        // one subdivided unit quad (as a triangle list index), instanced once per visible cell
        const n = SEGMENTS + 1, pos = [], idx = [];
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) pos.push(x / SEGMENTS, y / SEGMENTS);
        for (let y = 0; y < SEGMENTS; y++) for (let x = 0; x < SEGMENTS; x++) {
            const a = y * n + x, b = a + 1, c = a + n, d = c + 1;
            idx.push(a, c, b, b, c, d);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); // cells, filled in resize()
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(1, 1);
        this.indices = idx.length;
    }

    // ---------- faces ----------

    makeFaces(unit) {
        const { gl } = this, T = gl.TEXTURE_2D_ARRAY, tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(T, tex);
        gl.texStorage3D(T, LEVELS, gl.RGBA8, FACE_W, FACE_H, this.count);
        gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        anisotropy(gl, T, 4);
        return tex;
    }

    // Smaller copies (mipmaps) are made here, for the one face that changed: asking the GPU to
    // remake them would redo every face each time a picture loads.
    upload(unit, i, face) {
        const { gl, half } = this, T = gl.TEXTURE_2D_ARRAY;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.texSubImage3D(T, 0, 0, 0, i, FACE_W, FACE_H, 1, gl.RGBA, gl.UNSIGNED_BYTE, face);
        let from = face, w = FACE_W, h = FACE_H;
        for (let level = 1; level < LEVELS; level++) {
            const w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1);
            half.drawImage(from, 0, 0, w, h, 0, 0, w2, h2);
            gl.texSubImage3D(T, level, 0, 0, i, w2, h2, 1, gl.RGBA, gl.UNSIGNED_BYTE, half.getImageData(0, 0, w2, h2));
            from = half.canvas; w = w2; h = h2;
        }
    }

    // Copies what a tile shows right now onto another canvas, for the pop-up to grow out of.
    copyFace(i, canvas, zoom = 0) {
        const face = this.shown[i] >= 0.5 && this.paints[i] ? this.paints[i]() : paintCard(this.entries[i]);
        const { width: w, height: h } = canvas, z = 1 + zoom;
        canvas.getContext('2d').drawImage(face, (w - w * z) / 2, (h - h * z) / 2, w * z, h * z);
    }

    // Pictures appear one after another, nearest the middle of the screen first, each fading in over
    // its card. Called every frame; true while there is more to do.
    fadeIn(now, state) {
        const { waiting, fading, shown } = this;
        if (waiting.length && now >= this.nextAt) {
            const far = ({ i }) => {
                const cell = this.nearestCell(i, state.offset), c = this.cellCenter(cell.cx, cell.cy);
                return Math.hypot(c.x + state.offset.x, c.y + state.offset.y);
            };
            const next = waiting.reduce((a, b) => (far(b) < far(a) ? b : a));
            waiting.splice(waiting.indexOf(next), 1);
            this.upload(0, next.i, next.paint());
            fading.push({ i: next.i, t0: now });
            this.nextAt = now + FADE_GAP;
        }
        if (!fading.length) return waiting.length > 0;
        for (const f of fading) {
            const k = Math.min(1, Math.max(0, (now - f.t0) / (state.reduced ? FADE_MS / 3 : FADE_MS)));
            shown[f.i] = k * k * (3 - 2 * k);
        }
        this.fading = fading.filter((f) => shown[f.i] < 1);
        this.gl.uniform1fv(this.u['uShown[0]'], shown);
        if (this.cards && shown.every((s) => s === 1)) { // all in: the cards' memory (~45 MB, ~20 on phones) can go
            this.gl.activeTexture(this.gl.TEXTURE1);
            this.gl.bindTexture(this.gl.TEXTURE_2D_ARRAY, this.pictures);
            this.gl.deleteTexture(this.cards);
            this.cards = null;
        }
        return this.fading.length > 0 || waiting.length > 0;
    }

    // ---------- layout ----------

    resize(state) {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const dpr = pixelRatio(), { gl, u, canvas } = this;
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        gl.viewport(0, 0, canvas.width, canvas.height);

        // about four tiles across on a desktop; on a phone one nearly fills the width, so it can be read
        const cellW = Math.round(Math.min(Math.max(w * 0.24, Math.min(w * 0.76, 300)), 480));
        const cellH = Math.round(cellW * ASPECT);

        // keep the same spot centred when tile size changes
        if (this.layout && state) {
            const sx = cellW / this.layout.cellW, sy = cellH / this.layout.cellH;
            state.offset.x *= sx; state.offset.y *= sy;
            if (state.target) { state.target.x *= sx; state.target.y *= sy; }
        }

        const diag2 = (Math.hypot(w, h) / 2) ** 2;
        // how far out (in wall px) the screen corner reaches at the strongest curve
        const sCorner = Math.hypot(w / 2 + w * TILT_MAX, h / 2 + w * TILT_MAX) + 40;
        const kMax = K_MAX / diag2;
        const rMax = sCorner / Math.sqrt(Math.max(1 - kMax * sCorner * sCorner, 0.05));

        const cols = Math.ceil((2 * rMax) / cellW) + 3;
        const rows = Math.ceil((2 * rMax) / cellH) + 4;

        this.layout = { w, h, cellW, cellH, diag2, rMax, cols, rows };
        const cells = [];
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) cells.push(i, j);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cells), gl.STATIC_DRAW);
        gl.uniform2f(u.uRes, w, h);
        gl.uniform2f(u.uTile, cellW, cellH);
        gl.uniform1f(u.uDiag2, diag2);
    }

    // ---------- math shared with main.js ----------

    // Which project is in a cell: along the list by column, ROW_STEP further per row.
    indexAt(cx, cy) {
        const n = this.count;
        return (((cx + cy * this.step) % n) + n) % n;
    }

    cellCenter(cx, cy) {
        const { cellW, cellH } = this.layout;
        return { x: (cx + 0.5) * cellW, y: (cy + 0.5) * cellH };
    }

    // The copy of a project closest to the middle of the screen: best match in each nearby row.
    nearestCell(index, offset) {
        const { cellW, cellH } = this.layout;
        const n = this.count;
        const fx = -offset.x / cellW - 0.5;
        const fy = -offset.y / cellH - 0.5;
        let best = null, bestD = Infinity;
        for (let cy = Math.round(fy) - n; cy <= Math.round(fy) + n; cy++) {
            const first = index - cy * this.step;
            const cx = first + n * Math.round((fx - first) / n);
            const d = Math.hypot((cx - fx) * cellW, (cy - fy) * cellH);
            if (d < bestD) { bestD = d; best = { cx, cy }; }
        }
        return best;
    }

    // Wall point → viewport px (same formula as the vertex shader).
    project(wx, wy, state) {
        const { w, h, diag2 } = this.layout;
        const dx = wx + state.offset.x - state.tilt.x;
        const dy = wy + state.offset.y - state.tilt.y;
        const s = Math.sqrt(1 + (state.k * (dx * dx + dy * dy)) / diag2);
        return { x: w / 2 + state.tilt.x + dx / s, y: h / 2 + state.tilt.y + dy / s };
    }

    // A tile's corners in viewport px, clockwise from the top left.
    corners({ cx, cy }, state) {
        const { cellW, cellH } = this.layout;
        return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => this.project((cx + x) * cellW, (cy + y) * cellH, state));
    }

    // Viewport px → the cell under it. Exact inverse of project().
    pick(px, py, state) {
        const { w, h, diag2, cellW, cellH } = this.layout;
        const dx = px - w / 2 - state.tilt.x;
        const dy = py - h / 2 - state.tilt.y;
        const s2 = dx * dx + dy * dy;
        const K = state.k / diag2;
        const denom = 1 - K * s2;
        if (denom <= 0) return null;
        const f = 1 / Math.sqrt(denom); // r = s / sqrt(1 - K s²)
        const wx = state.tilt.x + dx * f - state.offset.x;
        const wy = state.tilt.y + dy * f - state.offset.y;

        const cx = Math.floor(wx / cellW);
        const cy = Math.floor(wy / cellH);
        return { cx, cy, index: this.indexAt(cx, cy) };
    }

    // ---------- draw ----------

    draw(state) {
        const { gl, u, layout: L } = this;
        gl.uniform2f(u.uOffset, state.offset.x, state.offset.y);
        gl.uniform2f(u.uBase, Math.floor((-state.offset.x - L.rMax) / L.cellW) - 1, Math.floor((-state.offset.y - L.rMax) / L.cellH) - 2);
        gl.uniform2f(u.uTilt, state.tilt.x, state.tilt.y);
        gl.uniform1f(u.uK, state.k);
        gl.uniform1f(u.uZoom, state.reduced ? 0 : 0.03);
        gl.uniform1f(u.uDim, state.dim);
        const f = state.focusVisible && state.focusCell, hv = state.hoverCell, up = state.lifted;
        gl.uniform3f(u.uFocus, f ? f.cx : 0, f ? f.cy : 0, f ? 1 : 0);
        gl.uniform3f(u.uHover, hv ? hv.cx : 0, hv ? hv.cy : 0, hv ? state.hover : 0);
        gl.uniform3f(u.uLifted, up ? up.cx : 0, up ? up.cy : 0, up ? 1 : 0);
        gl.drawElementsInstanced(gl.TRIANGLES, this.indices, gl.UNSIGNED_SHORT, 0, L.cols * L.rows);
    }
}
