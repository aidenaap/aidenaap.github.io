// Resume page: motion toggle (shared setting), solid top bar on scroll, the left-column
// section buttons (highlight the section you're reading), and the About photo deck.

const root = document.documentElement;

// ---------- reduced motion (same setting as the rink and portfolio) ----------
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
    const btn = document.querySelector('#motion-toggle');
    btn?.setAttribute('aria-pressed', String(reduced));
    const label = document.querySelector('.motion-label');
    if (label) label.textContent = reduced ? 'Motion reduced' : 'Reduce motion';
    if (typeof setupDeck === 'function') setupDeck();
}
mq.addEventListener('change', applyMotion);
document.querySelector('#motion-toggle')?.addEventListener('click', () => {
    const next = !reduced;
    store.set(next === mq.matches ? null : next ? 'reduced' : 'full');
    applyMotion();
});

// ---------- About photo deck ----------
// Photos sit in a fanned stack. Every few seconds the photo at the back slides out to the right
// from behind the stack, then comes in on top as the new front photo while the rest step back.
// Hover, keyboard focus or the button pauses it; reduced motion leaves the stack still.
const deck = document.querySelector('.photo-deck');
const CYCLE_MS = 3600;
const MOVE_MS = 750;  // matches the CSS transition
let cards = deck ? [...deck.querySelectorAll('.deck-card')] : []; // [front, ..., back]
let deckTimer = null;
let deckPaused = false;
let deckHeld = false; // hover or focus inside

const fanStep = () => parseFloat(getComputedStyle(deck).getPropertyValue('--fan')) || 40;
function pose(card, i) {
    const fan = fanStep();
    card.style.zIndex = String(cards.length - i);
    card.style.transform = `translateX(${i * fan}px) rotate(${i * 3.5}deg) scale(${1 - i * 0.05})`;
    card.style.filter = `brightness(${1 - i * 0.16})`;
}
function layoutDeck() { cards.forEach(pose); }
function cycleDeck() {
    if (cards.length < 2) return;
    const back = cards[cards.length - 1];
    // 1) out from behind the stack, to the right (still underneath)
    back.style.transform = `translateX(${back.offsetWidth * 0.8 + fanStep()}px) rotate(9deg) scale(0.96)`;
    back.style.filter = 'brightness(0.92)';
    // 2) then in on top as the new front photo
    setTimeout(() => {
        cards = [back, ...cards.slice(0, -1)];
        layoutDeck();
    }, MOVE_MS);
}
function setupDeck() {
    if (!deck) return;
    layoutDeck();
    clearInterval(deckTimer);
    deckTimer = null;
    if (reduced || deckPaused) return;
    deckTimer = setInterval(() => { if (!deckHeld && !document.hidden) cycleDeck(); }, CYCLE_MS);
}
if (deck) {
    deck.addEventListener('mouseenter', () => { deckHeld = true; });
    deck.addEventListener('mouseleave', () => { deckHeld = false; });
    deck.addEventListener('focusin', () => { deckHeld = true; });
    deck.addEventListener('focusout', () => { deckHeld = false; });
    deck.querySelector('.deck-toggle')?.addEventListener('click', (e) => {
        const btn = e.currentTarget;
        deckPaused = !deckPaused;
        btn.setAttribute('aria-pressed', String(deckPaused));
        btn.querySelector('span').textContent = deckPaused ? 'Play photos' : 'Pause photos';
        btn.querySelector('i').className = deckPaused ? 'fas fa-play' : 'fas fa-pause';
        setupDeck();
    });
    window.addEventListener('resize', layoutDeck);
}

applyMotion();

// ---------- top bar: solid once the page scrolls ----------
const topbar = document.querySelector('.topbar');
const onScroll = () => topbar.classList.toggle('is-scrolled', window.scrollY > 8);

// ---------- section buttons ----------
const nav = document.querySelector('.side-nav');
const links = [...nav.querySelectorAll('a[href^="#"]')];
const sections = links.map((a) => document.querySelector(a.hash)).filter(Boolean);
let current = null;

function setActive(id) {
    if (id === current) return;
    current = id;
    for (const a of links) {
        const on = a.hash === `#${id}`;
        if (on) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
        // on phones the buttons are a swipeable row: keep the active one in view
        if (on && nav.scrollWidth > nav.clientWidth) {
            nav.scrollTo({ left: a.offsetLeft - 20, behavior: reduced ? 'auto' : 'smooth' });
        }
    }
}

// the section you're reading is the last one whose heading has passed under the top bar
function spy() {
    const line = topbar.offsetHeight + (nav.offsetHeight < 80 ? nav.offsetHeight : 0) + 40;
    let id = sections[0]?.id;
    for (const s of sections) if (s.getBoundingClientRect().top - line <= 0) id = s.id;
    // at the very bottom, the last section wins even if it's short
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) id = sections[sections.length - 1].id;
    setActive(id);
}

// clicking a button scrolls there (CSS handles smoothness) and moves keyboard focus to it
for (const a of links) {
    a.addEventListener('click', (e) => {
        const target = document.querySelector(a.hash);
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        target.focus({ preventScroll: true });
        history.replaceState(null, '', a.hash);
        setActive(target.id);
    });
}

let ticking = false;
window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { onScroll(); spy(); ticking = false; });
}, { passive: true });
window.addEventListener('resize', spy);
onScroll();
spy();
