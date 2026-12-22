// Phone / small-window menu, shared by every page. Slides in from the right.
// Built from the links already in the top bar (.site-nav and .social), so those stay the only
// place to edit. <dialog> gives us Esc to close, trapped focus and an inert page behind it.

const topbar = document.querySelector('.topbar');
const controls = topbar?.querySelector('.topbar-controls');
const pages = topbar?.querySelector('.site-nav');
const social = topbar?.querySelector('.social');

if (controls && pages) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-btn icon-btn menu-btn';
    btn.setAttribute('aria-label', 'Open menu');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
    controls.append(btn);

    const menu = document.createElement('dialog');
    menu.className = 'menu';
    menu.setAttribute('aria-label', 'Menu');
    menu.innerHTML = '<button type="button" class="pill-btn icon-btn menu-close" aria-label="Close menu"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>';
    const nav = pages.cloneNode(true);
    nav.className = 'menu-nav';
    menu.append(nav);
    if (social) {
        const s = social.cloneNode(true);
        s.className = 'menu-social';
        menu.append(s);
    }
    document.body.append(menu);

    const close = () => {
        if (!menu.open || menu.classList.contains('is-closing')) return;
        if (document.documentElement.classList.contains('reduced')) { menu.close(); return; }
        menu.classList.add('is-closing');
        setTimeout(() => menu.close(), 200); // matches the CSS slide-out
    };
    menu.addEventListener('close', () => menu.classList.remove('is-closing'));
    menu.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    btn.addEventListener('click', () => menu.showModal());
    menu.addEventListener('click', (e) => {
        // a link closes it at once, so the page transition isn't hidden underneath
        if (e.target.closest('a')) menu.close();
        else if (e.target === menu || e.target.closest('.menu-close')) close(); // backdrop or X
    });
    // back to a wide window: the top bar shows the links again
    matchMedia('(min-width: 961px)').addEventListener('change', (e) => { if (e.matches && menu.open) menu.close(); });
}
