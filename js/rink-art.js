// Flat artwork for the rink, painted on 2D canvases and used as textures:
// the ice (markings, creases, centre logo) and the dasher-board ads.
// Units are feet; x runs along the rink (−100…100), z across it (−42.5…42.5).

export const RINK = { L: 200, W: 85, R: 28, H: 4 };
export const HW = RINK.L / 2;
export const HH = RINK.W / 2;

export const COLORS = {
    pale: '#E3EEE4',
    mint: '#97D2CE',
    teal: '#4F959E',
    sea: '#284A5C',
    deep: '#1B3644',
    ink: '#13293A',
    red: '#C8555C',  // muted hockey red for the markings
    gold: '#F8B500', // Yamabuki accent
};

// Goals are scaled up along with the puck so scoring is possible
// Goal lines sit 15.5 ft from the end boards (real rinks: 11) so the resurfacer has a clean lane behind the nets.
export const GOAL = { x: 84.5, half: 5.5, depth: 4.5, crease: 8, post: 0.3, height: 4 };

// End-zone faceoff circles double as the site navigation
// 20 ft out from the goal line, like a real rink
export const SPOTS = [
    { id: 'portfolio', x: -64.5, z: -22 },
    { id: 'resume', x: -64.5, z: 22 },
    { id: 'music', x: 64.5, z: -22 },
    { id: 'contact', x: 64.5, z: 22 },
];
export const SPOT_R = 15;

// ---------- board ads ----------
// Left to right as you look at the rink. The first and last are the ends of what you can see.
const LEFT_AD = 'ZAMBONI BY CSS';
const RIGHT_AD = 'POWERED BY CAFFEINE';
export const TECH = [
    'NODE.JS', 'REACT', 'MONGODB', 'QUICKBASE', 'PYTHON', 'REDIS', 'OPENAI API', 'PALANTIR',
    'CLAUDE API', 'VERCEL', 'JAVASCRIPT', 'SQLITE', 'TAILWIND', 'NEXT.JS', 'POSTGRESQL',
];
// Phones stand the rink on end and only the far end is readable, so a few go between the two.
const PHONE_TECH = ['REACT', 'CLAUDE API', 'NODE.JS'];
export const boardAds = (portrait) => {
    const front = portrait ? PHONE_TECH : TECH;
    return {
        front: [LEFT_AD, ...front, RIGHT_AD],
        spanFt: portrait ? 98 : 314,                 // length of board that can be read
    };
};

const FONT = `'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif`;

export function roundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// ---------- ice ----------
export function drawIce(pxPerFt = 10.24) {
    const s = pxPerFt;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(RINK.L * s);
    canvas.height = Math.round(RINK.W * s);
    const ctx = canvas.getContext('2d');
    const X = (x) => (x + HW) * s;
    const Y = (z) => (z + HH) * s;

    roundedRectPath(ctx, 0, 0, canvas.width, canvas.height, RINK.R * s);
    ctx.save();
    ctx.clip();

    // fresh ice: brighter in the middle, a touch of mint toward the boards
    const g = ctx.createRadialGradient(X(0), Y(0), 10 * s, X(0), Y(0), 110 * s);
    g.addColorStop(0, '#F3F8F3');
    g.addColorStop(0.6, COLORS.pale);
    g.addColorStop(1, '#CFE6E1');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // fine grain so the surface doesn't look like flat plastic
    for (let i = 0; i < 9000; i++) {
        ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(79,149,158,0.05)';
        ctx.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, 1.5, 1.5);
    }

    const thin = Math.max(0.22 * s, 2);
    const line = (x, color, w) => {
        ctx.fillStyle = color;
        ctx.fillRect(X(x) - (w * s) / 2, 0, w * s, canvas.height);
    };
    const circle = (x, z, r, color, width, fill) => {
        ctx.beginPath();
        ctx.arc(X(x), Y(z), r * s, 0, Math.PI * 2);
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (color) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
    };

    // blue lines (teal here), centre red line, goal lines
    line(-25, COLORS.teal, 1);
    line(25, COLORS.teal, 1);
    line(0, COLORS.red, 1);
    line(-GOAL.x, COLORS.red, 0.17 * 1.4);
    line(GOAL.x, COLORS.red, 0.17 * 1.4);

    // creases (nets are 3D meshes now)
    for (const side of [-1, 1]) {
        const gx = side * GOAL.x;
        ctx.beginPath();
        ctx.moveTo(X(gx), Y(-GOAL.crease));
        ctx.arc(X(gx), Y(0), GOAL.crease * s, -Math.PI / 2, Math.PI / 2, side > 0);
        ctx.closePath();
        ctx.fillStyle = 'rgba(151,210,206,0.75)';
        ctx.fill();
        ctx.strokeStyle = COLORS.red;
        ctx.lineWidth = thin;
        ctx.stroke();
    }

    // centre circle (the "AP" logo is a separate decal so it can stay upright on phones)
    circle(0, 0, 15, COLORS.teal, thin);

    // end-zone faceoff circles (the nav spots), with hash marks
    for (const p of SPOTS) {
        circle(p.x, p.z, SPOT_R, COLORS.red, thin * 1.4);
        circle(p.x, p.z, 1, null, 0, COLORS.red);
        ctx.fillStyle = COLORS.red;
        const zEdge = Math.sqrt(SPOT_R ** 2 - 2.875 ** 2);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            const hx = X(p.x + sx * 2.875) - thin / 2;
            const hy = Y(p.z + sz * zEdge);
            ctx.fillRect(hx, Math.min(hy, hy + sz * 2 * s), thin, 2 * s);
        }
    }
    // neutral-zone dots
    for (const x of [-20, 20]) for (const z of [-22, 22]) circle(x, z, 1, null, 0, COLORS.red);

    ctx.restore();

    // crisp edge where ice meets the boards
    roundedRectPath(ctx, 1, 1, canvas.width - 2, canvas.height - 2, RINK.R * s);
    ctx.strokeStyle = 'rgba(79,149,158,0.6)';
    ctx.lineWidth = 3;
    ctx.stroke();
    return canvas;
}

// ---------- dasher boards ----------
// One strip that wraps the rink; returns the canvas and how many feet of board it covers.
// One strip of ads exactly `lengthFt` long. Each panel is as wide as its words need, and the
// leftover space is shared out evenly. An empty name makes a blank panel.
export function drawAds(names, lengthFt, maxPx = 8192) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(8192, maxPx);
    const pxPerFt = canvas.width / lengthFt;
    canvas.height = Math.round(RINK.H * pxPerFt);
    const ctx = canvas.getContext('2d');
    const h = canvas.height;
    const kick = h * 0.16;
    ctx.font = `800 ${h * 0.42}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${h * 0.04}px`;

    const words = names.map((n) => ctx.measureText(n).width);
    const pad = (canvas.width - words.reduce((a, b) => a + b, 0)) / names.length;
    let x = 0;
    names.forEach((name, i) => {
        const w = words[i] + pad;
        // three looks in rotation; gold appears only as lettering, never as a background
        const look = name === LEFT_AD || name === RIGHT_AD ? 1 : [0, 2, 1][i % 3];
        ctx.fillStyle = [COLORS.pale, COLORS.sea, '#D3E7E2'][look];
        ctx.fillRect(x, 0, w + 1, h);
        ctx.fillStyle = [COLORS.teal, COLORS.gold, COLORS.sea][look];
        ctx.fillText(name, x + w / 2, (h - kick) / 2 + 2);
        ctx.fillStyle = 'rgba(40,74,92,0.25)';
        ctx.fillRect(x, 0, 2, h - kick);
        x += w;
    });
    // kick plate along the bottom
    ctx.fillStyle = COLORS.teal;
    ctx.fillRect(0, h - kick, canvas.width, kick);
    return canvas;
}

// ---------- centre-ice logo decal (fills the whole centre circle, r = 15 ft) ----------
export function drawLogo() {
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const ctx = c.getContext('2d');
    const m = 512, R = 506;
    // soft painted disc under the ice
    ctx.fillStyle = 'rgba(151,210,206,0.35)';
    ctx.beginPath(); ctx.arc(m, m, R, 0, Math.PI * 2); ctx.fill();
    // blue (Asagi teal) ring just inside the centre circle line
    ctx.strokeStyle = COLORS.teal;
    ctx.lineWidth = 22;
    ctx.beginPath(); ctx.arc(m, m, R - 40, 0, Math.PI * 2); ctx.stroke();
    // AP: as wide as the circle allows, gold with an ink outline so it reads on white ice
    let size = 640;
    ctx.font = `900 ${size}px ${FONT}`;
    while (ctx.measureText('AP').width > R * 1.45) ctx.font = `900 ${(size -= 10)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 26;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText('AP', m, m + size * 0.04);
    ctx.fillStyle = COLORS.gold;
    ctx.fillText('AP', m, m + size * 0.04);
    return c;
}

// ---------- rink glass: clear panels, seams, soft reflections (repeats every panel) ----------
export const GLASS_PANEL_FT = 8;
export function drawGlass() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const ctx = c.getContext('2d');
    // faint cool tint, a little stronger toward the bottom
    const g = ctx.createLinearGradient(0, 0, 0, c.height);
    g.addColorStop(0, 'rgba(227,238,228,0.06)');
    g.addColorStop(1, 'rgba(227,238,228,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
    // diagonal reflection streaks
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [x, w, a] of [[40, 26, 0.16], [78, 8, 0.12], [170, 14, 0.08]]) {
        const sg = ctx.createLinearGradient(x, 0, x + w, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)');
        sg.addColorStop(0.5, `rgba(255,255,255,${a})`);
        sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(x, c.height); ctx.lineTo(x + w, c.height);
        ctx.lineTo(x + w + 60, 0); ctx.lineTo(x + 60, 0);
        ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // seam between panels and a bright top edge
    ctx.fillStyle = 'rgba(227,238,228,0.55)';
    ctx.fillRect(0, 0, 3, c.height);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillRect(0, 0, c.width, 4);
    return c;
}

// ---------- arena floor / crowd, seen beyond the boards ----------
export function drawCrowd() {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 640;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(512, 320, 120, 512, 320, 560);
    g.addColorStop(0, 'rgba(19,41,58,0.95)');
    g.addColorStop(0.75, 'rgba(19,41,58,0.6)');
    g.addColorStop(1, 'rgba(19,41,58,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
    const tints = ['227,238,228', '151,210,206', '79,149,158', '248,181,0'];
    for (let i = 0; i < 2600; i++) {
        const x = Math.random() * c.width, y = Math.random() * c.height;
        const d = Math.hypot((x - 512) / 512, (y - 320) / 320);
        if (d < 0.62 || d > 1.05) continue; // seats only beyond the rink
        const t = tints[Math.random() < 0.06 ? 3 : Math.floor(Math.random() * 3)];
        ctx.fillStyle = `rgba(${t},${(0.08 + Math.random() * 0.22) * (1.1 - d)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1 + Math.random() * 2.2, 0, Math.PI * 2);
        ctx.fill();
    }
    return c;
}

// ---------- net mesh pattern ----------
export function drawNetting() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(64, 64);
    ctx.moveTo(64, 0); ctx.lineTo(0, 64);
    ctx.stroke();
    return c;
}
