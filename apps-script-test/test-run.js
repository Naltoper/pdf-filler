const fs = require("fs");
const path = require("path");
const Run = require("./run.js");

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}

function testDecisions() {
  assert(Run.normalizeDecision("accepted").status === "accepted", "legacy accepted");
  assert(Run.normalizeDecision("refused").status === "refused", "legacy refused");
  assert(Run.normalizeDecision({status: "edited", op: "text", text: "Hi", source: "review-card"}).text === "Hi", "edited object");
  assert(Run.normalizeDecision("nope") === null, "invalid string");
  assert(Run.decisionStatus({Z1: "accepted"}, "Z1") === "accepted", "status legacy");
  assert(Run.decisionStatus({}, "Z1") === "pending", "status pending");

  const planOps = [
    {op: "text", zone: "Z1", answer: 0, role: "value", text: "old1"},
    {op: "text", zone: "Z2", answer: 1, role: "value", text: "old2"},
    {op: "check", zone: "Z3", answer: 2, role: "choice"},
    {op: "text", zone: "Z4", answer: 3, role: "value", text: "pending"}
  ];
  const zones = {
    Z1: {id: "Z1", kind: "text"},
    Z2: {id: "Z2", kind: "text"},
    Z3: {id: "Z3", kind: "check"},
    Z4: {id: "Z4", kind: "text"},
    Z9: {id: "Z9", kind: "check"},
    Z10: {id: "Z10", kind: "text"}
  };
  const decisions = {
    Z1: "accepted",
    Z2: {status: "refused"},
    Z3: {status: "edited", op: "text", text: "hello", source: "review-card"},
    Z9: {status: "edited", op: "check", source: "yellow-zone"},
    Z10: {status: "edited", op: "text", text: "manual", source: "yellow-zone"}
  };
  const write = Run.applyDecisionOverrides(planOps, decisions, zones);
  assert(write.length === 4, "write op count " + write.length);
  assert(write.some(function (o) { return o.zone === "Z1" && o.text === "old1"; }), "accepted kept");
  assert(!write.some(function (o) { return o.zone === "Z2"; }), "refused excluded");
  assert(!write.some(function (o) { return o.zone === "Z4"; }), "pending excluded");
  assert(write.some(function (o) { return o.zone === "Z3" && o.op === "text" && o.text === "hello"; }), "text override");
  assert(write.some(function (o) { return o.zone === "Z9" && o.op === "check" && o.role === "manual"; }), "yellow check");
  assert(write.some(function (o) { return o.zone === "Z10" && o.op === "text" && o.text === "manual"; }), "yellow text");
  assert(Run.applyDecisionOverrides(planOps, {}, zones).length === 0, "empty decisions write none");
  const preview = Run.applyDecisionOverrides(planOps, decisions, zones, true);
  assert(preview.some(function (o) { return o.zone === "Z4" && o.text === "pending"; }), "preview keeps pending");
  assert(!preview.some(function (o) { return o.zone === "Z2"; }), "preview still drops refused");
  assert(preview.length === 5, "preview op count " + preview.length);
  assert(Run.applyDecisionOverrides(planOps, {}, zones, true).length === 4, "preview with no decisions = full fill");
  console.log("decision filter + overrides ok");
}

testDecisions();

const srcPath = process.argv[2];
const outPath = process.argv[3];
if (!srcPath || srcPath === "--decisions") {
  process.exit(0);
}

const pdfjsLib = require("./vendor/pdf.min.js");
const PDFLib = require("./vendor/pdf-lib.min.js");
const PdfTest = require("./logic.js");

pdfjsLib.GlobalWorkerOptions.workerSrc = path.resolve(__dirname, "vendor/pdf.worker.min.js");

(async () => {
  const bytes = new Uint8Array(fs.readFileSync(srcPath));
  const doc = await pdfjsLib.getDocument({data: bytes.slice(0)}).promise;
  const pages = [];
  let words = 0;
  let cells = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const view = page.getViewport({scale: 1});
    const [text, ops] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
    const found = PdfTest.findHelicopter(text.items);
    const rects = PdfTest.tableRectangles(ops.fnArray, ops.argsArray, pdfjsLib.OPS, view.width, view.height);
    words += found.length;
    cells += rects.length;
    pages.push({words: found, cells: rects});
    console.log(`page ${i}: helicopter=${found.length} cells=${rects.length}`);
  }
  await doc.destroy();
  const out = await PdfTest.markPdf(bytes, pages, PDFLib);
  fs.mkdirSync(path.dirname(outPath), {recursive: true});
  fs.writeFileSync(outPath, Buffer.from(out));
  console.log(`TOTAL helicopter=${words} cells=${cells}`);
  console.log(`wrote ${outPath}`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
