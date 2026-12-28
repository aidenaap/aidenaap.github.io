# Site Build Phases

## Site structure

```
/            → Center-ice landing (WebGL2)         index.html, css/rink.css, js/rink*.js
/portfolio/  → Infinite Asagi portfolio wall (WebGL2) portfolio/index.html, css/wall.css, js/main.js …
/resume/     → Resume page                          resume/index.html, css/resume.css, js/resume.js
/music/      → Music page (sleeve + spinning record, one track per scroll)
```
Shared by every page: `css/base.css` (Asagi palette, reset, top bar, buttons, page transition), `js/motion.js` (reduced-motion choice), `js/sweep.js` (page transition), `js/nav.js` (small-screen menu), `images/icons.svg` (icon sprite).
The reduced-motion choice is stored once (`wall-motion` in localStorage) and applies to every page.
No libraries and no build step. Both canvases run on `js/gl.js` (~50 lines of WebGL2 helpers): `js/rink-scene.js` draws the rink, `js/renderer.js` the wall.

### Performance rules
- Both canvases draw only while something moves, then the loop stops. Call `invalidate()` after changing anything they show.
- Page transition: transforms only (runs off the main thread). Don't animate a CSS variable on `<html>`: it restyles the whole page every frame.
- No `backdrop-filter` or live `blur()` over anything that moves.
- Images are WebP. A 1600px screenshot `x.webp` has an 800px twin `x-800.webp` for `srcset`. Each wall tile has its own 960×600 `images/tiles/<id>.webp` (`data-tile`); `data-image` + `data-ratio` is only for projects whose pop-up shows one plain picture.

---

## Landing: center ice

### Pass 1: basic format ✅
- [x] Overhead rink, camera tilted 20° so the far boards show; turns vertical on phones
- [x] Ice art: lines, creases, nets, faceoff circles + hash marks, "AP" centre logo
- [x] Dasher boards wrapping the rink with tech-stack ads
- [x] Cursor = stick: carves skate marks that fade over ~10s
- [x] Puck physics: ice friction, bounces off straight boards and rounded corners
- [x] Faceoff circles are the nav: real links pinned over each circle; settling the puck in one opens it
- [x] Music circle (was DJ) says "coming soon"; Resume points at the portfolio list view for now
- [x] Reduced motion: a still rink. No puck, stick, resurfacer or mini-game; normal cursor; circles are plain links
- [x] No WebGL / no JS: name + plain list of links
- [x] Redraws only while something moves

### Pass 2: detail ✅
- [x] Yamabuki gold accent (`--accent: #F8B500`) across the site: hovers, chips, goal light, stick tape, toggles, one gold stat tile
- [x] Cursor is a right-shot hockey stick (gold tape); the blade is the hit area
- [x] Solid puck, no shadow
- [x] Each faceoff circle is one link traced from the painted circle (the SVG ring is the exact click area and hover/focus ring); label sits on the faceoff dot and is never clipped
- [x] 3D nets (posts, crossbar, netting); goals only count from the front; gold lamp + edge flash; puck returns to centre
- [x] Goal horn: off by default, speaker toggle in the top bar (remembered)
- [x] Board ads (`js/rink-art.js`): 15 tools once each across the visible boards, "Zamboni by CSS" at the far left and "Powered by Caffeine" at the far right; panels size to their words; phones get a short set on the far end; boards facing away are blank
- [x] Taller boards with gold lettering mixed into the ads (no gold backgrounds); clear glass all the way round (seams, reflections, no text)
- [x] Resurfacer after 20s idle: two laps (the first along the boards, passing behind the nets), wipes marks, leaves a wet lane, pushes the puck (off in reduced motion). Detailed model: wheels, headlights, snow tank, driver under a canopy, beacon, conditioner + squeegee
- [x] Goal lines moved to 15.5 ft from the end boards (faceoff circles 20 ft out from them) so the resurfacer has a clean lane behind each net
- [x] Keyboard play: Tab to the rink, arrows skate, Space shoots
- [x] Two-edge skate marks; snow spray on hard stops; no puck trail
- [x] Gold "AP" with a blue ring fills the whole centre circle and stays upright on phones; faint crowd beyond the boards

### Page transitions ✅
- [x] Leaving: the screen fades to fresh ice (~0.3s)
- [x] Arriving: the page starts under that ice (CSS, from the first frame) and the resurfacer drives slowly across once, left → right (~2.2s), revealing it (`js/sweep.js`, sessionStorage hand-off)
- [x] On every `data-sweep` link (faceoff circles, top-bar Portfolio, the portfolio's AP logo) and when the puck settles in a circle
- [x] Reduced motion and Contact (email) skip it; the Back button restores the page cleanly

### Resume page ✅
- [x] `/resume/`, opened by the Resume circle; same top bar as the other pages (turns solid on scroll)
- [x] Full width; the left column lines up under the top bar's AP logo and is pinned (never moves): section buttons at the top (current one highlighted), GitHub + LinkedIn and a large Email Me at the bottom
- [x] Phones: the buttons become a sticky, swipeable tab row under the top bar
- [x] About: intro beside a photo deck (hockey, kayak, headshot in `images/about/`): every 3.6s the back photo slides out from behind and comes to the front; pause button, pauses on hover/focus, still with reduced motion. Then By the Numbers + Education (B.S. Computer Science, SDSU, 2023)
- [x] Featured Projects, Skills and Certifications: three equal columns edge to edge; By the Numbers: four
- [x] Contact: details + "Work With Elevare Web Solutions" with the six services as bullets
- [x] Featured Projects: StonkHub, KENRYU, RPi Plant Incrementor
- [x] Styled after the KENRYU UX/UI spec (3px radii, hairlines, Title Case, sparing accent, soft motion) in our colours and font
- [ ] The three featured projects also live in `portfolio/index.html`: edit both when details change
- [ ] KENRYU: live link

### Music page ✅
- [x] `/music/`, opened by the Music circle (sweep transition); same top bar as the other pages
- [x] Opens straight on track 1: the sleeve (real cover art, `images/music/`) fades in and a big record slides out of it (after the sweep, if arriving from the rink). Top edges stay in view, the bottom runs off the screen
- [x] Black glossy vinyl with a printed paper label per track; the page is lit by a blurred copy of the cover
- [x] Each track is printed on the right half of the record: kind, title, description, player, Open on SoundCloud
- [x] Our own play button + seek bar drive SoundCloud's widget, hidden behind them. If a browser won't let ours start the sound within 4s, SoundCloud's own player is shown instead
- [x] Tracks sit a quarter turn apart (`TURN` in `js/music.js`): one wheel/trackpad gesture, arrow key or cover button turns the record 90° and swaps the cover
- [x] Label spins at 33⅓ rpm while a track plays (text and player stay put); leaving a track pauses it
- [x] Address keeps the track (`/music/#track-2`); reduced motion swaps tracks in place; phones put the sleeve on top with the record below
- [x] Tracks: SPICY PARTY MIX #01, $MSTR. To add one, copy a `<section class="track">` in `music/index.html` (the comment there explains each field)

### Shared top bar ✅
- [x] Portfolio, Resume and Music links on every page as plain text: a gold underline sits under the current one and grows left → right on hover; no Contact link, the mail icon covers it
- [x] Social icons on every page, in this order: GitHub, LinkedIn, Instagram (`aiden_perez11`), Email
- [x] 960px and narrower: links + socials move into a menu that slides in from the right (`js/nav.js`, built from the top bar's own links)
- [x] Instagram also in the resume's contact list and left column

### Pass 3: ideas
- [ ] Resume PDF in the repo; add a Download button on the resume page
- [ ] Images inside the faceoff circles (e.g. portfolio collage, headshot)
- [ ] Shot power meter / slapshot (hold to charge)
- [x] Music page (see above)

---

## SEO (from `SEO-Playbook.md`)
- [x] Every page: own title, description, canonical, robots, Open Graph tags, icon, and one JSON-LD `@graph`. Canonical host is `https://aidenaap.github.io`, addresses end in `/`
- [x] `robots.txt`, `sitemap.xml` and `404.html` at the root; `_config.yml` keeps `PHASES.md` and `README.md` from being published as pages
- [x] One `<h1>` per page. The portfolio's sits outside the wall and the list so both views have it
- [x] Social images: `images/social-cover.jpg`, `images/social-cover-portfolio.jpg` (1200×630)
- Adding a project: also add it to the `ItemList` in the JSON-LD at the top of `portfolio/index.html` (and `numberOfItems`), its picture to `sitemap.xml`, and update `lastmod` and the project count in the page description
- Adding a track: same, in `music/index.html` and `sitemap.xml`
- Moving to a custom domain: replace `https://aidenaap.github.io/` in the four pages, `robots.txt` and `sitemap.xml`
- [ ] Search Console + Bing: verify, submit the sitemap, request indexing
- [ ] Own page per major project (e.g. `/portfolio/stonkhub/`): pop-ups have no address of their own to rank

---

# Portfolio wall

Goal: replace the scrolling one-page site with an infinite, curved WebGL "portfolio wall".
You drag or scroll across tiles, click one, and it opens a detail panel. The site keeps a
calmer reduced-motion version, full keyboard access, and a plain HTML list view as fallback.

**Stack:** static HTML/CSS/JS on GitHub Pages, no build step, plain WebGL2 (no library).

---

## Architecture (one source of truth)

```
index.html  ── <article> per tile (all content lives here, readable without JS)
   │
   ├─ js/main.js      state, input (drag/wheel/inertia), a11y buttons, dialog, history, modes
   ├─ js/renderer.js  instanced wall, curve shader, CPU picking (exact inverse of the curve)
   ├─ js/tiles.js     draws each article's tile face into its own texture layer (2D canvas)
   └─ js/morph.js     grows the pop-up out of its tile and shrinks it back (Web Animations)
```

- The **articles are the content.** The wall, the hidden buttons, the dialog and the list view all read from them.
- **Shared state** (`offset`, `target`, `focusCell`, `hoverCell`, `reduced`) is written only by handlers in `main.js`. The renderer only reads it.
- `openTile()` and `focusTile()` are the only ways in, so mouse, touch and keyboard can't drift out of sync.

## Motion levels

| Level | When | Behaviour |
|---|---|---|
| Full | Default | Inertia, curve deepens with drag speed, cursor parallax, hover lift, pan-to-tile, panel grows out of its tile and shrinks back into it |
| Reduced | OS `prefers-reduced-motion`, or the site's Motion toggle | Fixed curve, 1:1 drag with no momentum, no parallax, snap to tile, panel fades only |
| List | No WebGL2, JS off, or "List" view picked | Plain semantic HTML cards |

The Motion toggle is saved in `localStorage`. It overrides the OS setting until changed.

---

## Phase 1: Wall core ✅ *(draft v1)*
- [x] Content moved into semantic `<article>` elements, grouped by section (doubles as list view and SEO)
- [x] Instanced grid: one draw call; only tiles near the viewport are drawn, and tiles wrap forever
- [x] Curved "dome" projection in the vertex shader (subdivided quads so edges bend)
- [x] Flush grid: tiles touch (no gaps or stagger), 16:10, hairline between them; the curve is unchanged
- [x] Each row runs through all 15 projects and starts 4 further along than the row above (`ROW_STEP` in `js/main.js`), so a project never repeats in its own row or column within 15 tiles
- [x] Hover: gold edge and a slight picture zoom inside the tile
- [x] One texture layer per tile, painted from its article (project screenshot, or initials until there is one)
- [x] First load: each tile starts as its card (title + tools); pictures fade in one after another from the middle of the screen (`FADE_MS`, `FADE_GAP` in `js/renderer.js`)
- [x] Drag (pointer events, works on touch), wheel/trackpad pan, inertia
- [x] CPU picking using the closed-form inverse of the curve
- [x] Redraw only when something changes (idle wall = 0 GPU work)

## Phase 2: Accessibility layer ✅ *(draft v1)*
- [x] Canvas is `aria-hidden`; one real `<button>` per unique tile, in a visually hidden list
- [x] Roving tabindex: the wall is one Tab stop, arrow keys move between tiles in grid order
- [x] Focus pans to the **nearest copy** of the tile; shader draws a cream ring just inside its edge
- [x] Ring only on `:focus-visible` (mouse clicks don't show it)
- [x] Visible label chip naming the focused tile
- [x] Skip link to the list view
- [x] Native `<dialog>`: focus stays inside, Esc closes, focus returns to the tile
- [x] Deep links (`#stonkhub`) and back button closes the panel

## Phase 3: Motion levels ✅ *(draft v1)*
- [x] `prefers-reduced-motion` honoured, including live changes
- [x] Site Motion toggle saved per visitor
- [x] WebGL2 failure → list view, wall toggle hidden

## Phase 3.5: Content additions 🟡 *(tiles added, details needed)*
The wall is projects only: 15 tiles. About, education, stats, skills, certifications, services, contact and jobs live on `/resume/`.
Screenshots always show their full width on the tile and in the pop-up; the title sits on a solid strip below (`drawScreenshot` in `js/tiles.js`).
Every pop-up shows the tools (`.tags`) as a ruled "Built With" list to the right of the description, links underneath; no pills anywhere (KENRYU spec: small radii, hairlines, Title Case).
Pipeline (DJ Toolkit, Remotion, PrepSwift, Google Business Scraper, Movie Reel AI): an optional `<ol class="pipeline">` right after the `<h3>`, above the hero image, shows how data moves through the project as connected arrows, above the description. Dark steps with a gold edge that heats up; the last step is solid gold ("goal light").
The main picture always sits under the title. Projects with one image or a video get that from `data-image` / `data-video`; projects with a gallery opt in (StonkHub, Hal Hargrave Speaking, 10-Team, Movie Reel AI, iPad Dashboard): `<a class="hero">` right after the `<h3>` puts one big image under the title, then description, tools and links, then the remaining screenshots.
A project with several screenshots gets a `.gallery` in its article: the pop-up shows one per row with a caption beside it (see DJ Toolkit). `.gallery.clips` puts vertical videos side by side (see Remotion Ad Generator). `.shot-narrow` keeps a small upright screenshot at its own size (see iPad Dashboard).
List view: the order is the order of the articles in `portfolio/index.html` (the wall uses `WALL_ORDER` in `js/main.js`). Hero images are centred. Screenshots fold behind a "View more" button at the right of the links row (`buildMore` in `js/main.js`); without JavaScript they are simply visible, and the pop-up always shows them. Small cards sit three to a row, `.entry-half` cards two to a row, `.entry-full` cards alone on a row.

| Tile | Still needed |
|---|---|
| RPi Plant Incrementor | Still image for its tile (has a YouTube demo) |
| Elevare Tools | Real B2B CRM screenshot (placeholder now); generated text posts screenshot |
| KENRYU | Live link |
| Poverty Pirate | GitHub link |

## Phase 4: Content & visuals
- [ ] Mixed tile sizes (1×1, 2×1, 1×2) for a masonry feel; picking and nav to match
- [ ] Self-hosted web font; paint the tiles after `document.fonts.ready`
- [ ] Add Elevare client projects as their own tiles (screenshots + short case notes)
- [ ] Resume PDF tile and header link
- [x] Smaller images: 960px WebP tiles, 800px / 1600px screenshots picked by screen size
- [x] Favicon, Open Graph image, page `<title>` per open tile

## Phase 5: Reveal polish ✅
- [x] True tile → panel morph (`js/morph.js`): starts on the tile's four projected corners, the tile's picture lands on the panel's main picture, and closing plays it back. The tile leaves an empty slot in the wall meanwhile (`state.lifted`). Direct links and the list view use a plain entrance; reduced motion only fades
- [x] Panel layouts per kind (`data-kind`, set in `fillPanel`): `gallery` scrolls through hero, text and screenshots; `image` and `video` size the picture so the text fits on the same screen. The planned experience and stat layouts were dropped: those live on `/resume/`, and the wall is projects only
- [x] Previous / Next bar along the bottom of the panel, plus the left and right arrow keys. On the wall they go to the tile beside it; in the list, to the card above or below. Stepping replaces the address, so Back leaves the pop-up
- [x] Every pop-up has the same frame size, so the buttons don't move between projects

## Phase 6: Mobile & performance 🟡 *(real-phone check left)*
- [x] Phones: tiles are 76% of the screen width (300px at most), with bigger small print on the tile (`SMALL` in `js/tiles.js`)
- [x] Drag feel (`GLIDE_MS`, `MAX_THROW`, `SLOP` in `js/main.js`): touch glides longer, 60 Hz and 120 Hz screens throw the same, touching a gliding wall stops it without opening a tile, and two fingers zoom the page
- [x] WebGL context loss: the wall and the rink rebuild themselves when the browser gives the GPU back; if it hasn't after 3 seconds, the wall switches to the list
- [x] Tiles upload one at a time (no 38 MB atlas); phones paint them at 640×400, so textures take 41 MB instead of 92 MB while loading
- [x] Lighthouse: accessibility, best practices and SEO are 100 on the wall and the rink. The home page no longer flashes its plain links while the rink loads (`rink-wait`)
- [x] `css/wall.css` moved onto the design tokens (`BASEWEBSITE.md`): 0 audit errors, 0 rendered errors at seven sizes. Every page must load `css/tokens.css` before `css/base.css`
- [ ] Check frame time on a mid-range Android phone (needs a real device: a test machine without a graphics card can't measure it)

## Phase 7: QA & launch
- [ ] Screen reader pass: VoiceOver (macOS + iOS), NVDA (Windows)
- [ ] Keyboard-only pass; reduced-motion pass; Safari, Firefox, Chrome, Edge
- [ ] Merge `wall-redesign` → `main`; confirm GitHub Pages deploy
- [x] Remove unused `styles.css` / `script.js` / images from the old site

---

## Fixes carried over from the old site
- Stray text ("Index · HTML / Copy") at the very top of the old `index.html`
- Email links pointed at Cloudflare `/cdn-cgi/l/email-protection` URLs, which don't work on GitHub Pages
- Poverty Pirate's "View Project" link pointed to the RPi Plant Incrementor repo; removed until the GitHub link is ready (commented spot in `portfolio/index.html`)
- Backend speed-up at Apex is 17x everywhere (the About text used to say 12x)
