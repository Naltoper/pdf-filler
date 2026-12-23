# Apps Script page

Three pasteable files for Google Apps Script: **Code.gs** + **Index.html** + **Style.html**.

## Architecture

- `Code.gs` serves the page (`doGet`) and exposes `getClientCoreBundle()`.
- `Index.html` is an Apps Script **HTML template**. On load, `<?!= getClientCoreBundle() ?>` injects client engines (utils, `Prepare`, `Run`) into the page, and `<?!= include("Style") ?>` injects the CSS from `Style.html`.
- Fill/prepare logic runs entirely in the browser. PDF and JSON stay in IndexedDB. There is **no** `google.script.run` round-trip for business data.

## Build

Sources of truth:

- `Index.template.html` — UI markup and scripts (`___STYLE___` and `___BUNDLE___` markers)
- `style.css` — all the page's CSS
- `client-utils.js` — cache, ZIP, sources helpers, PDF CDN loaders
- `prepare.js` / `run.js` — engines (also used by the Node test harness)

```bash
node apps-script-test/build.js
```

Writes:

- `Code.gs` — paste into the Apps Script project
- `Index.html` — paste as the `Index` HTML file (keeps `<?!= getClientCoreBundle() ?>` and `<?!= include("Style") ?>`)
- `Style.html` — paste as a new HTML file named `Style` (Apps Script has no `.css` files, so the CSS is wrapped in `<style>`)
- `Index.local.html` — same UI with engines inlined for local browser QA (gitignored)

## Local tests

```bash
node apps-script-test/test-run.js --decisions
node apps-script-test/test-feedback.js   # feedback-for-gemini.csv merge rules (gem/FEEDBACK.md)
```
