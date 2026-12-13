# Apps Script page

Pasteable pair for Google Apps Script: **Code.gs** + **Index.html**.

## Architecture

- `Code.gs` serves the page (`doGet`) and exposes `getClientCoreBundle()`.
- `Index.html` is an Apps Script **HTML template**. On load, `<?!= getClientCoreBundle() ?>` injects client engines (utils, `Prepare`, `Run`) into the page.
- Fill/prepare logic runs entirely in the browser. PDF and JSON stay in IndexedDB. There is **no** `google.script.run` round-trip for business data.

## Build

Sources of truth:

- `Index.template.html` — UI + design (`___BUNDLE___` marker)
- `client-utils.js` — cache, ZIP, sources helpers, PDF CDN loaders
- `prepare.js` / `run.js` — engines (also used by the Node test harness)

```bash
node apps-script-test/build.js
```

Writes:

- `Code.gs` — paste into the Apps Script project
- `Index.html` — paste as the `Index` HTML file (keeps `<?!= getClientCoreBundle() ?>`)
- `Index.local.html` — same UI with engines inlined for local browser QA (gitignored)

## Local tests

```bash
node apps-script-test/test-run.js --decisions
```
