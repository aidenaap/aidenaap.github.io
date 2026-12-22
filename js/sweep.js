// Page transition: one slow pass of an overhead ice resurfacer.
//
// Leaving a page: the screen fades to fresh ice, then the next page loads.
// Arriving: the page starts under that same ice (painted by CSS from the very first frame,
// see the small script in each page's <head>), and the resurfacer drives left → right once,
// wiping the ice away to reveal the page.
// Used by every link marked [data-sweep] (the faceoff circles, the top-bar Portfolio link,
// the portfolio's AP logo) and by rink.js when the puck settles in a circle.
//
// The hand-off is a short-lived note in sessionStorage (works on GitHub Pages).
// Reduced motion skips all of it.

const KEY = 'rink-sweep';
const SWEEP_MS = 2200;
const FADE_MS = 280;

const root = document.documentElement;

function reducedMotion() {
    let pref = null;
    try { pref = localStorage.getItem('wall-motion'); } catch { /* private mode */ }
    return pref ? pref === 'reduced' : matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Top-down resurfacer facing right. Asagi teal body, Yamabuki trim, conditioner at the back.
const VEHICLE = `
<svg viewBox="0 0 220 130" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="sw-body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5FA5AE"/><stop offset="0.5" stop-color="#4F959E"/><stop offset="1" stop-color="#3F838C"/>
    </linearGradient>
    <linearGradient id="sw-glass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#E3EEE4" stop-opacity="0.55"/><stop offset="1" stop-color="#97D2CE" stop-opacity="0.2"/>
    </linearGradient>
    <pattern id="sw-tread" width="4" height="4" patternUnits="userSpaceOnUse">
      <rect width="4" height="4" fill="#0F1E27"/><rect width="2" height="4" fill="#1E2F3A"/>
    </pattern>
  </defs>
  <!-- tyres with tread -->
  <g fill="url(#sw-tread)">
    <rect x="40" y="3" width="34" height="13" rx="4"/><rect x="40" y="114" width="34" height="13" rx="4"/>
    <rect x="150" y="3" width="34" height="13" rx="4"/><rect x="150" y="114" width="34" height="13" rx="4"/>
  </g>
  <!-- conditioner at the back: housing, water bar, squeegee -->
  <rect x="2" y="6" width="22" height="118" rx="6" fill="#F8B500"/>
  <rect x="6" y="12" width="12" height="106" rx="3" fill="#D99E00"/>
  <rect x="0" y="10" width="4" height="110" rx="2" fill="#13293A"/>
  <g fill="#97D2CE" fill-opacity="0.8"><circle cx="12" cy="24" r="2"/><circle cx="12" cy="44" r="2"/><circle cx="12" cy="64" r="2"/><circle cx="12" cy="84" r="2"/><circle cx="12" cy="104" r="2"/></g>
  <!-- body with gold trim -->
  <rect x="20" y="12" width="190" height="106" rx="18" fill="url(#sw-body)"/>
  <rect x="20" y="12" width="190" height="8" rx="4" fill="#F8B500"/>
  <rect x="20" y="110" width="190" height="8" rx="4" fill="#F8B500"/>
  <!-- snow tank with shavings and vents -->
  <rect x="36" y="27" width="100" height="76" rx="10" fill="#284A5C"/>
  <path d="M46 40 q10 -6 20 0 t20 0 t20 0 t20 0 v50 q-10 6 -20 0 t-20 0 t-20 0 t-20 0 z" fill="#E3EEE4" fill-opacity="0.9"/>
  <g fill="#FFFFFF" fill-opacity="0.85"><circle cx="58" cy="52" r="3"/><circle cx="76" cy="70" r="2.5"/><circle cx="98" cy="58" r="3.5"/><circle cx="116" cy="78" r="2.5"/><circle cx="64" cy="82" r="2"/></g>
  <text x="86" y="73" text-anchor="middle" font-family="Segoe UI, system-ui, sans-serif" font-weight="900" font-size="24" fill="#F8B500" stroke="#13293A" stroke-width="1.2">AP</text>
  <g stroke="#13293A" stroke-opacity="0.35" stroke-width="2" stroke-linecap="round">
    <line x1="40" y1="31" x2="40" y2="99"/><line x1="132" y1="31" x2="132" y2="99"/>
  </g>
  <!-- driver's deck under a clear canopy -->
  <rect x="142" y="26" width="58" height="78" rx="10" fill="#13293A"/>
  <rect x="150" y="48" width="18" height="34" rx="5" fill="#284A5C"/>
  <rect x="155" y="52" width="16" height="26" rx="6" fill="#F8B500"/>
  <circle cx="163" cy="65" r="8" fill="#0F1E27"/><circle cx="165" cy="62.5" r="2.5" fill="#E3EEE4" fill-opacity="0.5"/>
  <circle cx="182" cy="65" r="9" fill="none" stroke="#E3EEE4" stroke-width="2.5"/>
  <line x1="182" y1="56" x2="182" y2="74" stroke="#E3EEE4" stroke-width="2"/>
  <rect x="140" y="22" width="62" height="86" rx="12" fill="url(#sw-glass)" stroke="#E3EEE4" stroke-width="2.5"/>
  <g fill="#13293A"><rect x="140" y="22" width="6" height="6" rx="1"/><rect x="196" y="22" width="6" height="6" rx="1"/><rect x="140" y="102" width="6" height="6" rx="1"/><rect x="196" y="102" width="6" height="6" rx="1"/></g>
  <circle cx="171" cy="34" r="5" fill="#F8B500" stroke="#D99E00" stroke-width="1.5"/>
  <!-- mirrors, bumper, headlights with a soft beam -->
  <rect x="196" y="4" width="10" height="5" rx="2" fill="#13293A"/><rect x="196" y="121" width="10" height="5" rx="2" fill="#13293A"/>
  <rect x="208" y="16" width="6" height="98" rx="3" fill="#13293A"/>
  <circle cx="212" cy="26" r="5" fill="#FFF4CC"/><circle cx="212" cy="104" r="5" fill="#FFF4CC"/>
  <circle cx="216" cy="26" r="7" fill="#FFF4CC" fill-opacity="0.25"/><circle cx="216" cy="104" r="7" fill="#FFF4CC" fill-opacity="0.25"/>
</svg>`;

const easeInOut = (t) => 0.5 - Math.cos(Math.PI * t) / 2; // gentle, even pace

function run(ms, onFrame) {
    return new Promise((resolve) => {
        const t0 = performance.now();
        const tick = (now) => {
            const k = Math.min(1, (now - t0) / ms);
            onFrame(k);
            if (k < 1) requestAnimationFrame(tick);
            else resolve();
        };
        requestAnimationFrame(tick);
    });
}

let leaving = false;

// Fade to fresh ice, then go to `url`.
export async function leaveTo(url) {
    if (reducedMotion() || leaving) { window.location.href = url; return; }
    leaving = true;
    try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now() })); } catch { /* ignore */ }
    const fade = document.createElement('div');
    fade.className = 'sweep-fade';
    document.body.append(fade);
    await run(FADE_MS, (k) => { fade.style.opacity = String(k); });
    window.location.href = url;
}

// On arrival: one pass, left → right, revealing this page.
async function arrive() {
    let note = null;
    try { note = JSON.parse(sessionStorage.getItem(KEY) || 'null'); sessionStorage.removeItem(KEY); } catch { /* ignore */ }
    if (!note || Date.now() - note.t > 6000 || reducedMotion()) { endCover(); return; }
    if (!root.classList.contains('arriving')) return; // head script decided not to cover

    const wrap = document.createElement('div');
    wrap.className = 'sweep';
    wrap.setAttribute('aria-hidden', 'true');
    const sheen = document.createElement('div');
    sheen.className = 'sweep-sheen';
    const car = document.createElement('div');
    car.className = 'sweep-car';
    car.innerHTML = VEHICLE;
    wrap.append(sheen, car);
    document.body.append(wrap);

    const W = window.innerWidth;
    const H = window.innerHeight * 1.15;
    const L = (H * 220) / 130; // vehicle length on screen (viewBox 220 × 130)
    car.style.height = `${H}px`;
    car.style.width = `${L}px`;
    await run(SWEEP_MS, (k) => {
        const x = -L + (W + L) * easeInOut(k);      // vehicle's left edge
        const edge = Math.max(0, x + L * 0.08);      // just behind the conditioner
        car.style.left = `${x}px`;
        sheen.style.left = `${edge - 160}px`;        // wet gloss trailing the machine
        root.style.setProperty('--reveal', `${edge}px`);
    });
    endCover();
    wrap.remove();
}

function endCover() {
    root.classList.remove('arriving');
    root.style.removeProperty('--reveal');
    // pages with their own entrance (the Music page's record) start it now
    document.dispatchEvent(new Event('sweepdone'));
}

// Links marked [data-sweep] use the transition (same-site page links only).
document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-sweep]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target === '_blank' || a.origin !== window.location.origin) return;
    e.preventDefault();
    leaveTo(a.href);
});

// Coming back with the Back button can restore this page mid-transition: clean up.
window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    leaving = false;
    document.querySelectorAll('.sweep, .sweep-fade').forEach((n) => n.remove());
    endCover();
});

arrive();
