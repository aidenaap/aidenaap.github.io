// Draws one "face" per tile into a single canvas (texture atlas) for the WebGL wall.
// Everything is read from the <article> elements, so editing the HTML updates the wall.

export const FACE_W = 960;
export const FACE_H = 600; // 16:10, like the tiles
export const PAD = 8; // empty border around each face so mipmaps don't bleed between tiles

const S = FACE_W / 640; // scale factor so sizes below read in "640px design" units
// Asagi (浅葱) palette: #E3EEE4 → #97D2CE → #4F959E → #284A5C
const COLORS = {
    pale: '#E3EEE4',  // 0%   text on dark, light tiles
    mint: '#97D2CE',  // 29%  accent, light tiles
    teal: '#4F959E',  // 60%
    sea: '#284A5C',   // 100% default tile surface
    deep: '#1B3644',  // a step darker than 100%, for contrast
    ink: '#13293A',   // text on light tiles
    gold: '#F8B500',  // Yamabuki accent
};
const PALE = (a) => `rgba(227,238,228,${a})`;
const DEEP = (a) => `rgba(27,54,68,${a})`;
const FONT = `'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif`;

export function createAtlas(entries) {
    const cellW = FACE_W + PAD * 2;
    const cellH = FACE_H + PAD * 2;
    // stay within 4096px, the texture size every WebGL2 device supports
    const cols = Math.min(Math.ceil(Math.sqrt(entries.length)), Math.floor(4096 / cellW));
    const rows = Math.ceil(entries.length / cols);
    if (rows * cellH > 4096) console.warn('Atlas taller than 4096px; reduce FACE_W/FACE_H');

    const canvas = document.createElement('canvas');
    canvas.width = cols * cellW;
    canvas.height = rows * cellH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = COLORS.deep;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const listeners = new Set();
    const images = new Map();

    const drawFace = (i) => {
        const el = entries[i];
        const x = (i % cols) * cellW + PAD;
        const y = Math.floor(i / cols) * cellH + PAD;
        ctx.save();
        ctx.translate(x, y);
        ctx.beginPath();
        ctx.rect(0, 0, FACE_W, FACE_H);
        ctx.clip();
        drawProject(ctx, el, images.get(i));
        ctx.restore();
    };

    entries.forEach((el, i) => {
        drawFace(i);
        const src = el.dataset.image;
        if (!src) return;
        const img = new Image();
        img.decoding = 'async';
        img.src = src;
        img.decode()
            .then(() => {
                images.set(i, img);
                drawFace(i);
                listeners.forEach((fn) => fn());
            })
            .catch(() => { /* keep the placeholder face */ });
    });

    return {
        canvas,
        cols,
        rows,
        size: { w: canvas.width, h: canvas.height },
        cell: { w: cellW, h: cellH },
        onChange: (fn) => listeners.add(fn),
    };
}

// ---------- face painter ----------

function drawProject(ctx, el, img) {
    const face = el.dataset.face;
    if (img) {
        // a title that wraps to two lines sits higher, so the fade behind it starts higher too
        ctx.font = `700 ${44 * S}px ${FONT}`;
        const wraps = lineBreak(ctx, el.dataset.title || heading(el), FACE_W - 68 * S, 2).length > 1;
        drawScreenshot(ctx, img, wraps ? 0.3 : 0.44);
    } else {
        fill(ctx, COLORS[face] || COLORS.sea);
        if (el.dataset.video) drawPlay(ctx, FACE_W / 2, FACE_H * 0.36, 54 * S);
        else drawMonogram(ctx, el.dataset.title || heading(el));
    }
    const tags = texts(el, '.tags li').slice(0, 3);
    let y = FACE_H - 34 * S;
    if (tags.length) {
        drawTools(ctx, tags, 34 * S, y - 4 * S, 19 * S);
        y -= 42 * S;
    }
    y = drawTitleBlock(ctx, el, 34 * S, y, COLORS.pale, COLORS.mint, 44 * S);
}

// ---------- helpers ----------

function fill(ctx, color) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, FACE_W, FACE_H);
}

function heading(el) {
    return (el.querySelector('h3')?.textContent || '').trim();
}

function texts(el, selector) {
    return [...el.querySelectorAll(selector)].map((n) => n.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// The whole width of the screenshot, from the top (never cropped left or right). It fades into
// the solid strip at the bottom where the title sits.
function drawScreenshot(ctx, img, fadeFrom = 0.44) {
    fill(ctx, COLORS.deep);
    const h = (img.naturalHeight / img.naturalWidth) * FACE_W;
    ctx.drawImage(img, 0, 0, FACE_W, h);
    const end = Math.min(h, FACE_H * (fadeFrom + 0.38));
    const start = FACE_H * fadeFrom;
    const g = ctx.createLinearGradient(0, start, 0, end);
    g.addColorStop(0, DEEP(0));
    g.addColorStop(0.5, DEEP(0.78));
    g.addColorStop(1, DEEP(1));
    ctx.fillStyle = g;
    ctx.fillRect(0, start, FACE_W, FACE_H - start);
}

function label(ctx, text, x, y, color, size, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.font = `600 ${size}px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * 0.12}px`;
    ctx.fillText(text, x, y);
    ctx.restore();
}

// Title (wrapped, up to 2 lines) with kicker above it. Draws upward from baseline y.
function drawTitleBlock(ctx, el, x, y, titleColor, kickerColor, size) {
    const title = el.dataset.title || heading(el);
    ctx.font = `700 ${size}px ${FONT}`;
    const lines = lineBreak(ctx, title, FACE_W - x * 2, 2);
    ctx.fillStyle = titleColor;
    for (let i = lines.length - 1; i >= 0; i--) {
        ctx.fillText(lines[i], x, y);
        y -= size * 1.12;
    }
    const kicker = el.dataset.kicker;
    if (kicker) label(ctx, kicker.toUpperCase(), x + 2, y + size * 0.12, kickerColor, 18 * S);
    return y;
}

function lineBreak(ctx, text, maxW, maxLines) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxW && line) {
            lines.push(line);
            line = word;
            if (lines.length === maxLines) break;
        } else line = test;
    }
    if (lines.length < maxLines && line) lines.push(line);
    else if (line && lines.length === maxLines) lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '…');
    return lines;
}

// one line of tools with a hairline between them; stops before running off the tile
function drawTools(ctx, items, x, y, size) {
    ctx.font = `600 ${size}px ${FONT}`;
    const gap = size * 0.7;
    items.forEach((item, i) => {
        const w = ctx.measureText(item).width;
        if (x + w > FACE_W - 34 * S) return;
        if (i) {
            ctx.fillStyle = PALE(0.4);
            ctx.fillRect(x, y - size * 0.82, 1.5 * S, size);
            x += gap;
        }
        ctx.fillStyle = PALE(0.88);
        ctx.fillText(item, x, y);
        x += w + gap;
    });
}

// Large faint initials for project tiles that have no screenshot yet
function drawMonogram(ctx, title) {
    const words = title.replace(/[^\w\s.]/g, '').split(/\s+/).filter(Boolean);
    const text = (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
    ctx.save();
    ctx.fillStyle = PALE(0.08);
    ctx.font = `800 ${250 * S}px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(text, FACE_W - 26 * S, 240 * S);
    ctx.fillStyle = COLORS.gold;
    ctx.fillRect(34 * S, 40 * S, 46 * S, 5 * S);
    ctx.restore();
}

function drawPlay(ctx, cx, cy, r) {
    ctx.fillStyle = PALE(0.12);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.pale;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.45, cy - r * 0.65);
    ctx.lineTo(cx + r * 0.75, cy);
    ctx.lineTo(cx - r * 0.45, cy + r * 0.65);
    ctx.closePath();
    ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
}
