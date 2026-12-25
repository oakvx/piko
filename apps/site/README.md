# The Piko website

One desk, one lamp, one Piko. The page is plain HTML in two languages, and a three.js scene stands behind it.
Published at <https://oakvx.github.io/piko/>.

```bash
npm ci
npm run dev        # http://localhost:5173, Italian at /it/
npm test           # copy, links, demo, download, scene and brand checks
npm run build      # static files in dist/
```

You need Node 22 or newer.

## How it is made

| | |
| --- | --- |
| `src/content/en.js`, `src/content/it.js` | Every word of the page. The two files must keep the same shape. |
| `src/page.js` | The template. It runs at build time, so the page can be read without JavaScript. |
| `src/main.js` | Scroll, the red button, the simulated approval, the download |
| `src/demo.js` | The five steps as a small state machine. It never leaves "waiting" by itself. |
| `src/world/` | The scene: jelly, lamp, room, laptop screen, quality levels |
| `src/world/stations.js` | Where every object stands and where the camera goes in each section |
| `public/models/` | The objects, ready to ship: about 3 MB in all |

Rules worth knowing before you change something:

- **Quoted messages are real.** Anything under `real` or `code` in the copy must exist in `src/piko`. A test looks
  it up.
- **The page asks first too.** It makes no request to other sites until someone presses "Prepare the download";
  then it asks GitHub for the latest preview, shows file, size, date and SHA-256, and waits again.
- **The red button really stops the scene.** While it is pressed nothing moves and nothing is drawn.
- **Reduced motion** gets a still scene that cuts from one section to the next. Without WebGL, or with `?still`,
  the page shows a picture instead and everything else works the same.
- The scene chooses one of four levels of finish and steps down when frames are late. A computer that can't keep up
  even with the lowest one gets the picture. `?q=0` to `?q=3` forces a level; `?debug` leaves the scene in
  `window.piko`.

## Pictures, models and brand

```bash
npm run assets     # downloads the Poly Haven originals and makes them small
npm run photos     # retakes the official pictures from the live scene (needs Playwright with Chromium)
npm run brand      # rewrites logos, icons, labels and colours, here and in the desktop app
```

The objects come from [Poly Haven](https://polyhaven.com) and are CC0. Authors are listed in `src/credits.js` and
thanked at the bottom of the page. Piko itself is sculpted by [`brand/mascot`](../../brand/mascot). The typeface is
Besley, SIL Open Font License 1.1; the licence sits next to the font files.

## Publishing

[`site.yml`](../../.github/workflows/site.yml) tests and builds the site on every pull request that touches it, and
publishes it to GitHub Pages from `main`. It needs one setting, once: **Settings, Pages, Source: GitHub Actions**.
