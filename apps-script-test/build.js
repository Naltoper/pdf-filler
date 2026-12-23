#!/usr/bin/env node
/**
 * Build pasteable Apps Script files from sources:
 *   Index.template.html + style.css + client-utils.js + prepare.js + run.js
 *   → Code.gs (engines via PdfFillerCore / getClientCoreBundle)
 *   → Index.html (UI template with <?!= getClientCoreBundle() ?> and <?!= include("Style") ?>)
 *   → Style.html (style.css wrapped in <style>, the third Apps Script file)
 *   → Index.local.html (same UI with engines inlined for local browser QA)
 *
 * The page does not send PDF/JSON to Google. getClientCoreBundle() is evaluated
 * server-side when doGet() runs HtmlService.createTemplateFromFile("Index").
 * It injects Prepare / Run / utils into the page; there is no google.script.run
 * round-trip for fill logic.
 */
const fs = require("fs");
const path = require("path");

const dir = __dirname;

function read(name) {
  return fs.readFileSync(path.join(dir, name), "utf8");
}

function stripModuleExport(src) {
  const lines = src.split(/\r?\n/);
  while (lines.length) {
    const t = lines[lines.length - 1].trim();
    if (!t) {
      lines.pop();
      continue;
    }
    if (t.startsWith("if (typeof module") || t.includes("module.exports")) {
      lines.pop();
      continue;
    }
    break;
  }
  return lines.join("\n").replace(/\s+$/, "") + "\n";
}

function wrapFactory(name, body) {
  // prepare.js / run.js: optional header comment + const X = (function(){ ... })();
  const m = body.match(
    /(?:^|\n)(?:const|var)\s+([A-Za-z0-9_]+)\s*=\s*\(function\s*\([^)]*\)\s*\{([\s\S]*)\}\)\s*\(\s*\)\s*;\s*$/
  );
  if (!m) {
    throw new Error("Expected IIFE module shape for " + name);
  }
  let inner = m[2];
  // Drop a leading "use strict" — factory adds its own.
  inner = inner.replace(/^\s*"use strict";\s*/, "");
  return "function " + name + "() {\n  \"use strict\";\n" + inner + "\n}\n";
}

function buildClientBundleSource() {
  const utils = stripModuleExport(read("client-utils.js"));
  const prepare = stripModuleExport(read("prepare.js"));
  const run = stripModuleExport(read("run.js"));

  const prepareFactory = wrapFactory("prepareModuleFactory", prepare);
  const runFactory = wrapFactory("runModuleFactory", run);

  // client-utils already defines clientCoreUtilsFactory
  return { utils, prepareFactory, runFactory };
}

function buildCodeGs() {
  const { utils, prepareFactory, runFactory } = buildClientBundleSource();
  return `/**
 * AIRBUS HELICOPTERS — PDF Questionnaire Filler
 * File 1/3: Code.gs (Web App entry + client engines)
 * Files 2/3 and 3/3: Index.html (page) and Style.html (its CSS).
 *
 * Confidentiality: the server only assembles and serves the HTML/JS page.
 * PDF libraries (pdf.js, pdf-lib) load in the browser; PDF/JSON stay in
 * IndexedDB. No business data is sent to Google via google.script.run.
 *
 * After updating Code.gs + Index.html + Style.html:
 * Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy.
 */

/**
 * HTTP entry for the Google Apps Script Web App.
 * Evaluates Index.html and injects the client engines via getClientCoreBundle().
 */
function doGet() {
  return HtmlService.createTemplateFromFile("Index")
    .evaluate()
    .setTitle("Airbus Helicopters — Questionnaire Filling")
    .setSandboxMode(HtmlService.SandboxMode.IFRAME)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Called from Index.html as <?!= include("Style") ?>: the page's CSS lives in
 * its own Apps Script file, Style.html.
 */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/**
 * Called from Index.html as <?!= getClientCoreBundle() ?>.
 * Returns the JS for utils / Prepare / Run (no google.script.run fill API).
 */
function getClientCoreBundle() {
  return PdfFillerCore.buildClientBundle();
}

/**
 * Namespace wrapping client engines so Apps Script globals stay clean.
 */
const PdfFillerCore = (function () {
  "use strict";

${utils}

${prepareFactory}

${runFactory}

  function buildClientBundle() {
    var parts = [
      "(" + clientCoreUtilsFactory.toString() + ")(window);",
      "var Prepare = (" + prepareModuleFactory.toString() + ")(); window.Prepare = Prepare;",
      "var Run = (" + runModuleFactory.toString() + ")(); window.Run = Run;"
    ];
    return parts.join("\\n").replace(/<\\/script/gi, "<\\\\/script");
  }

  return {
    buildClientBundle: buildClientBundle
  };
})();
`;
}

function styleTag() {
  return "<style>\n" + read("style.css") + "</style>";
}

function buildIndex(kind) {
  // kind: "apps" → <?!= getClientCoreBundle() ?>, "local" → inlined bundle
  let template = read("Index.template.html");
  if (!template.includes("___BUNDLE___")) {
    throw new Error("Index.template.html missing ___BUNDLE___ marker");
  }
  let bundle;
  if (kind === "apps") {
    bundle = "<?!= getClientCoreBundle() ?>";
  } else {
    const { utils, prepareFactory, runFactory } = buildClientBundleSource();
    // eslint-disable-next-line no-new-func
    const exportFns = new Function(
      utils +
        "\n" +
        prepareFactory +
        "\n" +
        runFactory +
        "\n" +
        "return { clientCoreUtilsFactory: clientCoreUtilsFactory, prepareModuleFactory: prepareModuleFactory, runModuleFactory: runModuleFactory };"
    );
    const fns = exportFns();
    bundle = [
      "(" + fns.clientCoreUtilsFactory.toString() + ")(window);",
      "var Prepare = (" + fns.prepareModuleFactory.toString() + ")(); window.Prepare = Prepare;",
      "var Run = (" + fns.runModuleFactory.toString() + ")(); window.Run = Run;"
    ]
      .join("\n")
      .replace(/<\/script/gi, "<\\/script");
  }
  if (!template.includes("___STYLE___")) {
    throw new Error("Index.template.html missing ___STYLE___ marker");
  }
  const style = kind === "apps" ? '<?!= include("Style") ?>' : styleTag();
  template = template.replace("___STYLE___", function () {
    return style;
  });
  // Use a function replacer: bundle contains $' / $& from regex messages,
  // which String.replace would treat as special patterns.
  return template.replace("___BUNDLE___", function () {
    return bundle;
  });
}

function main() {
  const code = buildCodeGs();
  fs.writeFileSync(path.join(dir, "Code.gs"), code);
  fs.writeFileSync(path.join(dir, "Index.html"), buildIndex("apps"));
  fs.writeFileSync(path.join(dir, "Style.html"), styleTag() + "\n");
  fs.writeFileSync(path.join(dir, "Index.local.html"), buildIndex("local"));
  console.log(
    "built Code.gs (%d bytes), Index.html (%d bytes), Style.html (%d bytes), Index.local.html (%d bytes)",
    Buffer.byteLength(code),
    Buffer.byteLength(fs.readFileSync(path.join(dir, "Index.html"))),
    Buffer.byteLength(fs.readFileSync(path.join(dir, "Style.html"))),
    Buffer.byteLength(fs.readFileSync(path.join(dir, "Index.local.html")))
  );
}

main();
