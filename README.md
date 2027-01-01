# JobHunterX — website

Served by GitHub Pages from this branch (`gh-pages`, root).

- `index.html` — the page
- `assets/style.css`, `assets/app.js` — styles and the built script
- `assets/fonts`, `assets/shots` — bundled fonts and real app screenshots
- `guides/` — guide pages (plain HTML, styled by `assets/guide.css`)
- `sitemap.xml`, `llms.txt`, `404.html`, `assets/og.png` — search, AI assistants, missing pages, link previews
- `src/` — source: `gl.js` (Three.js stage), `main.js` (GSAP, Lenis, UI)

Rebuild after editing `src/`:

```bash
npm install
```

```bash
npm run build
```

Built with Three.js, GSAP (ScrollTrigger, SplitText) and Lenis — all bundled into `assets/app.js`, nothing loads from a CDN.

When a guide changes, update its visible date, its `dateModified` and its `lastmod` in `sitemap.xml`.

Do not delete `google993c46ed66d65c48.html`: it keeps the site verified in Google Search Console.
