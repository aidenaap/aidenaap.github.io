// The pop-up grows out of its tile and shrinks back into it.
//
// The panel starts as the tile: its top part (the tile's shape) is mapped onto the tile's four
// corners on screen, perspective included, and the rest is clipped away. A copy of the tile's
// face covers that part, lands on the panel's main picture and fades into it.
// Corners move in straight lines, so the path is worked out here and handed over as keyframes.

const OPEN_MS = 520, CLOSE_MS = 400;
const STEPS = 30;

const lerp = (a, b, e) => a + (b - a) * e;
const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const easeOut = (t) => 1 - (1 - t) ** 4;
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

let running = null; // { anims, progress() } while a morph plays

export function stopMorph() {
    running?.anims.forEach((a) => a.cancel());
    running = null;
}

// quad: the tile's corners in viewport px, clockwise from the top left. media: the panel's main
// picture, if it has one. Resolves true when it has played to the end, false if it was stopped.
export function morph({ panel, face, quad, media, open }) {
    // e: 0 = tile, 1 = panel. Closing midway through opening carries on from where it is.
    const from = running ? running.progress() : open ? 0 : 1;
    stopMorph();
    const e = (t) => (open ? lerp(from, 1, easeOut(t)) : from * (1 - easeInOut(t)));

    const box = panel.getBoundingClientRect();
    const round = getComputedStyle(panel).borderTopLeftRadius;
    const W = box.width, H = box.height;
    const R = Math.min(W * (face.height / face.width), H); // the part that starts as the tile
    const start = quad.map((p) => [p.x - box.left, p.y - box.top]);
    const end = [[0, 0], [W, 0], [W, R], [0, R]];

    face.style.top = `${panel.scrollTop}px`;
    face.style.width = `${panel.clientWidth}px`;
    face.style.height = `${R}px`;
    const m = media?.getBoundingClientRect();
    const land = m && m.top >= box.top && m.top < box.bottom
        ? { x: m.left - box.left, y: m.top - box.top, s: m.width / panel.clientWidth }
        : null; // nothing to land on: the face stays put and goes sooner

    const panelFrames = [], faceFrames = [];
    for (let i = 0; i <= STEPS; i++) {
        const k = e(i / STEPS);
        const q = start.map((p, j) => [lerp(p[0], end[j][0], k), lerp(p[1], end[j][1], k)]);
        panelFrames.push({
            transform: toQuad(q, W, R),
            clipPath: `inset(0 0 ${((H - R) * (1 - k)).toFixed(2)}px 0 round ${round})`,
        });
        faceFrames.push({
            transform: `translate(${(land?.x ?? 0) * k}px, ${(land?.y ?? 0) * k}px) scale(${lerp(1, land?.s ?? 1, k)})`,
            opacity: 1 - smooth(0.8, land ? 0.995 : 0.94, k),
        });
    }
    const opts = { duration: open ? OPEN_MS : CLOSE_MS, fill: 'both' };
    const anims = [panel.animate(panelFrames, opts), face.animate(faceFrames, opts)];
    const mine = running = {
        anims,
        progress: () => e(anims[0].effect.getComputedTiming().progress ?? 1),
    };
    return anims[0].finished.then(() => running === mine, () => false);
}

// CSS matrix that puts a W × R rectangle onto four corners (a perspective transform).
function toQuad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]], W, R) {
    const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
    const den = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
    const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3;
    const d = y1 - y0 + g * y1, f = y3 - y0 + h * y3;
    const n = [a / W, d / W, 0, g / W, b / R, f / R, 0, h / R, 0, 0, 1, 0, x0, y0, 0, 1];
    return `matrix3d(${n.map((v) => v.toFixed(8)).join(',')})`;
}
