// The reduced-motion choice, shared by every page: the OS setting, unless the visitor picked the
// other one with the top bar's Motion button (kept in localStorage as "wall-motion").

const KEY = 'wall-motion';
const root = document.documentElement;
const mq = matchMedia('(prefers-reduced-motion: reduce)');
const btn = document.querySelector('#motion-toggle');
const label = document.querySelector('.motion-label');
const listeners = [];

export const motion = { reduced: false };
export const onMotion = (fn) => listeners.push(fn); // called after every change

function apply() {
    let pref = null;
    try { pref = localStorage.getItem(KEY); } catch { /* private mode */ }
    motion.reduced = pref ? pref === 'reduced' : mq.matches;
    root.classList.toggle('reduced', motion.reduced);
    btn?.setAttribute('aria-pressed', String(motion.reduced));
    if (label) label.textContent = motion.reduced ? 'Motion reduced' : 'Reduce motion';
    listeners.forEach((fn) => fn());
}
mq.addEventListener('change', apply);
btn?.addEventListener('click', () => {
    const next = !motion.reduced;
    try { // only remember a choice that differs from the OS setting
        if (next === mq.matches) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next ? 'reduced' : 'full');
    } catch { /* private mode */ }
    apply();
});
apply();
