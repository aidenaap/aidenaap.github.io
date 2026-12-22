// Curved, infinite WebGL wall. Reads shared state; never writes it (except offset rescale on resize).
//
// Projection: a tile at distance d (px) from the curve centre is drawn at d / w,
// with w = sqrt(1 + K·|d|²). Far tiles squeeze toward a circle that sits outside the
// screen, which gives a dome look and never folds over. The inverse is exact, so
// picking is plain arithmetic (see pick()).

import { Renderer, Program, Mesh, Geometry, Texture } from '../vendor/ogl.min.js';

export const K_BASE = 0.42;    // resting curvature (dimensionless, < 1)
export const K_MAX = 0.72;     // curvature at fast drags (full motion only)
export const TILT_MAX = 0.025; // parallax shift of the curve centre, as a fraction of width
const SEGMENTS = 8;            // quad subdivisions so tile edges bend with the curve
const ASPECT = 10 / 16;        // tile height / width (same as the faces in tiles.js)

const vertex = /* glsl */ `#version 300 es
precision highp float;
in vec2 position;
in vec2 aCell;

uniform vec2 uRes, uOffset, uBase, uTile, uTilt;
uniform vec2 uAtlasCell, uAtlasInset, uAtlasFace;
uniform float uAtlasCols, uK, uDiag2, uZoom, uCount, uStep;
uniform vec3 uFocus, uHover;

out vec2 vUv;
out vec2 vLocal;
out float vFocus;
out float vHover;
out float vShade;

void main() {
    vec2 cell = uBase + aCell;
    vec2 center = (cell + 0.5) * uTile; // tiles touch: one cell = one tile

    vFocus = uFocus.z * (1.0 - step(0.5, distance(cell, uFocus.xy)));
    vHover = uHover.z * (1.0 - step(0.5, distance(cell, uHover.xy)));

    vec2 local = (position - 0.5) * uTile;  // px from tile centre
    vLocal = local;

    vec2 rel = center + local + uOffset; // px from screen centre, y down
    vec2 d = rel - uTilt;
    float r2 = dot(d, d) / uDiag2;
    float w = sqrt(1.0 + uK * r2);
    vShade = clamp(r2 * 0.55, 0.0, 1.0);

    vec2 toNdc = vec2(2.0, -2.0) / uRes;
    gl_Position = vec4(uTilt * toNdc * w + d * toNdc, 0.0, w);

    // which project lives in this cell (see indexAt), and where its face is in the atlas
    float idx = floor(mod(cell.x + cell.y * uStep, uCount) + 0.5);
    if (idx >= uCount) idx = 0.0; // float mod can land on uCount itself
    vec2 slot = vec2(mod(idx, uAtlasCols), floor(idx / uAtlasCols));
    vec2 uvLocal = local / uTile / (1.0 + uZoom * vHover) + 0.5; // hover zooms the picture inside its tile
    vUv = slot * uAtlasCell + uAtlasInset + uvLocal * uAtlasFace;
}`;

const fragment = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D tAtlas;
uniform vec2 uTile;
uniform float uDim;
uniform vec3 uDeep, uPale, uInk, uGold;

in vec2 vUv;
in vec2 vLocal;
in float vFocus;
in float vHover;
in float vShade;
out vec4 fragColor;

void main() {
    // px in from the tile's nearest edge
    vec2 q = uTile * 0.5 - abs(vLocal);
    float e = min(q.x, q.y);
    float aa = max(fwidth(e), 0.75);

    vec3 col = texture(tAtlas, vUv).rgb;
    col *= 1.0 + 0.12 * vHover;
    // hairline where tiles meet; turns gold and a little thicker on hover
    float line = 1.0 - smoothstep(-aa, aa, e - mix(1.0, 3.0, vHover));
    col = mix(col, mix(uDeep, uGold, vHover), line);
    col = mix(col, uDeep, vShade * 0.7 * (1.0 - 0.5 * vHover)); // fade toward the rim

    // keyboard focus ring, just inside the tile: pale band edged in ink, readable on any picture
    float band = 1.0 - smoothstep(-aa, aa, e - 9.0);
    float pale = smoothstep(-aa, aa, e - 2.5) - smoothstep(-aa, aa, e - 6.5);
    col = mix(col, mix(uInk, uPale, pale), band * vFocus);

    fragColor = vec4(col * uDim, 1.0);
}`;

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

export class Wall {
    constructor(canvas, { atlas, count, step }) {
        this.canvas = canvas;
        this.atlas = atlas;
        this.count = count;
        this.step = step;
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);

        this.renderer = new Renderer({ canvas, dpr: this.dpr, webgl: 2, antialias: true });
        if (!this.renderer.isWebgl2) throw new Error('WebGL2 unavailable');
        const gl = (this.gl = this.renderer.gl);
        gl.clearColor(...hex('#1B3644'), 1);

        this.texture = new Texture(gl, {
            image: atlas.canvas,
            flipY: false,
            generateMipmaps: true,
            minFilter: gl.LINEAR_MIPMAP_LINEAR,
            anisotropy: 4,
        });
        atlas.onChange(() => { this.texture.needsUpdate = true; this.onTextureChange?.(); });

        const { w: aw, h: ah } = atlas.size;
        this.program = new Program(gl, {
            vertex,
            fragment,
            depthTest: false,
            depthWrite: false,
            cullFace: false,
            uniforms: {
                tAtlas: { value: this.texture },
                uRes: { value: [1, 1] },
                uOffset: { value: [0, 0] },
                uBase: { value: [0, 0] },
                uTile: { value: [1, 1] },
                uCount: { value: count },
                uStep: { value: step },
                uTilt: { value: [0, 0] },
                uAtlasCols: { value: atlas.cols },
                uAtlasCell: { value: [atlas.cell.w / aw, atlas.cell.h / ah] },
                uAtlasInset: { value: [8 / aw, 8 / ah] },
                uAtlasFace: { value: [(atlas.cell.w - 16) / aw, (atlas.cell.h - 16) / ah] },
                uK: { value: K_BASE },
                uDiag2: { value: 1 },
                uZoom: { value: 0 },
                uDim: { value: 1 },
                uDeep: { value: hex('#1B3644') },
                uPale: { value: hex('#E3EEE4') },
                uInk: { value: hex('#13293A') },
                uGold: { value: hex('#F8B500') },
                uFocus: { value: [0, 0, 0] },
                uHover: { value: [0, 0, 0] },
            },
        });

        // one subdivided unit quad, instanced once per visible cell
        const n = SEGMENTS + 1;
        const pos = new Float32Array(n * n * 2);
        for (let y = 0; y < n; y++)
            for (let x = 0; x < n; x++) pos.set([x / SEGMENTS, y / SEGMENTS], (y * n + x) * 2);
        const idx = new Uint16Array(SEGMENTS * SEGMENTS * 6);
        let k = 0;
        for (let y = 0; y < SEGMENTS; y++)
            for (let x = 0; x < SEGMENTS; x++) {
                const a = y * n + x, b = a + 1, c = a + n, d = c + 1;
                idx.set([a, c, b, b, c, d], k);
                k += 6;
            }
        this.quad = { pos, idx };
        this.mesh = null;
        this.layout = null;
    }

    // ---------- layout ----------

    resize(state) {
        const w = window.innerWidth;
        const h = window.innerHeight;
        this.renderer.setSize(w, h);

        const cellW = Math.round(Math.min(Math.max(w * 0.24, 230), 480));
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
        this.buildInstances(cols, rows);
    }

    buildInstances(cols, rows) {
        const cells = new Float32Array(cols * rows * 2);
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) cells.set([i, j], (j * cols + i) * 2);
        this.mesh?.geometry.remove();
        const geometry = new Geometry(this.gl, {
            position: { size: 2, data: this.quad.pos },
            index: { data: this.quad.idx },
            aCell: { size: 2, data: cells, instanced: 1 },
        });
        this.mesh = new Mesh(this.gl, { geometry, program: this.program, frustumCulled: false });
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
        const L = this.layout;
        const u = this.program.uniforms;
        u.uRes.value = [L.w, L.h];
        u.uOffset.value = [state.offset.x, state.offset.y];
        u.uBase.value = [
            Math.floor((-state.offset.x - L.rMax) / L.cellW) - 1,
            Math.floor((-state.offset.y - L.rMax) / L.cellH) - 2,
        ];
        u.uTile.value = [L.cellW, L.cellH];
        u.uTilt.value = [state.tilt.x, state.tilt.y];
        u.uK.value = state.k;
        u.uDiag2.value = L.diag2;
        u.uZoom.value = state.reduced ? 0 : 0.03;
        u.uDim.value = state.dim;
        const f = state.focusVisible && state.focusCell;
        u.uFocus.value = f ? [f.cx, f.cy, 1] : [0, 0, 0];
        const hv = state.hoverCell;
        u.uHover.value = hv ? [hv.cx, hv.cy, state.hover] : [0, 0, 0];
        this.renderer.render({ scene: this.mesh });
    }
}
