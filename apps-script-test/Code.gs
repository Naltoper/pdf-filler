/**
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

/* Client utils shared by the Apps Script page (cache, ZIP, sources, PDF CDN loaders). */
function clientCoreUtilsFactory(global) {
  "use strict";

  var PDF_FILLER_CONFIG = {
    pdfUrl: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    workerUrl: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
    pdflibUrl: "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js",
    standardFontDataUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/standard_fonts/"
  };
  function cacheDb() {
    if (!cacheDbPromise) {
      cacheDbPromise = new Promise(function (resolve, reject) {
        var req = indexedDB.open("pdffill", 1);
        req.onupgradeneeded = function () { req.result.createObjectStore("files"); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    }
    return cacheDbPromise;
  }
  function cachePut(key, record) {
    return cacheDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("files", "readwrite");
        tx.objectStore("files").put(record, key);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function () {});
  }
  function cacheDel(key) {
    return cacheDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("files", "readwrite");
        tx.objectStore("files").delete(key);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function () {});
  }
  function cacheAll() {
    return cacheDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("files", "readonly");
        var store = tx.objectStore("files");
        var keysReq = store.getAllKeys();
        var valsReq = store.getAll();
        var keys, vals;
        keysReq.onsuccess = function () { keys = keysReq.result; };
        valsReq.onsuccess = function () { vals = valsReq.result; };
        tx.oncomplete = function () {
          var out = {};
          (keys || []).forEach(function (key, i) { out[key] = vals[i]; });
          resolve(out);
        };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function cacheClear() {
    return cacheDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("files", "readwrite");
        tx.objectStore("files").clear();
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function clearDecisionStorage() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key && key.indexOf("pdffill-decisions:") === 0) keys.push(key);
      }
      keys.forEach(function (key) { localStorage.removeItem(key); });
    } catch (err) {}
  }
  function bytesOf(value) {
    if (value instanceof ArrayBuffer) return value.slice(0);
    var view = value instanceof Uint8Array ? value : new Uint8Array(value);
    return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
  }
  function textOf(record) {
    if (!record) return "";
    return typeof record.bytes === "string" ? record.bytes : new TextDecoder().decode(record.bytes);
  }
  function fileOf(record) {
    return new File([record.bytes], record.name, {type: record.type || ""});
  }
  function byteSize(bytes) {
    var n;
    if (typeof bytes === "string") n = window.TextEncoder ? new TextEncoder().encode(bytes).length : bytes.length;
    else n = bytes.byteLength || bytes.length || 0;
    if (n < 1024) return n + " o";
    if (n < 1048576) return Math.round(n / 1024) + " KB";
    return (n / 1048576).toFixed(1) + " MB";
  }
  function asBytes(data) {
    if (typeof data === "string") return new TextEncoder().encode(data);
    if (data instanceof Uint8Array) return data;
    return new Uint8Array(data);
  }
  function crc32(bytes) {
    if (!crc32.table) {
      var table = new Uint32Array(256), n, c, k;
      for (n = 0; n < 256; n++) {
        c = n;
        for (k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        table[n] = c >>> 0;
      }
      crc32.table = table;
    }
    var crc = 0xffffffff, i;
    for (i = 0; i < bytes.length; i++) crc = crc32.table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function buildZip(files) {
    var locals = [], central = [], offset = 0;
    files.forEach(function (file) {
      var nameBytes = new TextEncoder().encode(file.name);
      var data = asBytes(file.bytes);
      var crc = crc32(data);
      var local = new Uint8Array(30 + nameBytes.length);
      var view = new DataView(local.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, data.length, true);
      view.setUint32(22, data.length, true);
      view.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);
      var rec = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(rec.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      rec.set(nameBytes, 46);
      locals.push(local, data);
      central.push(rec);
      offset += local.length + data.length;
    });
    var centralSize = central.reduce(function (sum, part) { return sum + part.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    var parts = locals.concat(central, [end]);
    var total = parts.reduce(function (sum, part) { return sum + part.length; }, 0);
    var out = new Uint8Array(total), pos = 0;
    parts.forEach(function (part) { out.set(part, pos); pos += part.length; });
    return out;
  }
  function saveBlob(bytes, name, type) {
    var link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bytes], {type: type}));
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
  function extractJsonText(raw) {
    var text = String(raw || "").replace(/^\uFEFF/, "").trim();
    var fenced = text.match(/```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```/i);
    if (fenced) return fenced[1].trim();
    if (text.indexOf("```") === 0) text = text.replace(/^```(?:json)?[ \t]*/, "").replace(/```\s*$/, "").trim();
    return text;
  }
  function answersData() {
    if (!window.__fillAnswers || !window.__fillAnswers.text) return null;
    try { return JSON.parse(window.__fillAnswers.text); }
    catch (err) { return null; }
  }
  function answersZoneMap(data) {
    data = data || answersData();
    return data && data.form && typeof data.form.zone_map === "string" ? data.form.zone_map : "";
  }
  function mapSourcesDoc(parsed, answers) {
    var warnings = [];
    var byN = {};
    var zoneMap = parsed && typeof parsed.zone_map === "string" ? parsed.zone_map : "";
    var list = parsed && Array.isArray(parsed.sources) ? parsed.sources : [];
    var answerList = answers && Array.isArray(answers.answers) ? answers.answers : null;
    var expectedMap = answersZoneMap(answers);
    if (expectedMap && zoneMap && expectedMap !== zoneMap) {
      warnings.push("These sources look like they belong to a different form or version than the answers you pasted. Nothing is blocked — please check each justification before you trust it.");
    }
    if (answerList && list.length && list.length !== answerList.length) {
      warnings.push("The sources list has " + list.length + " item(s), but the answers list has " + answerList.length + ". Matching entries are still shown.");
    }
    var seen = {};
    list.forEach(function (entry, idx) {
      if (!entry || typeof entry !== "object") {
        warnings.push("Skipped a source entry that is not an object.");
        return;
      }
      var n = entry.n;
      if (typeof n !== "number" || !isFinite(n) || Math.floor(n) !== n || n < 1) {
        warnings.push("Skipped a source entry with an invalid number (n).");
        return;
      }
      if (seen[n]) {
        warnings.push("Skipped duplicate source number " + n + ".");
        return;
      }
      if (typeof entry.source !== "string") {
        warnings.push("Skipped source number " + n + " because its text is missing.");
        return;
      }
      if (answerList && n > answerList.length) {
        warnings.push("Skipped source number " + n + " because it is past the end of the answers list.");
        return;
      }
      if (answerList) {
        var ans = answerList[n - 1];
        if (ans) {
          if (typeof entry.ref === "string" && entry.ref !== ans.ref) {
            warnings.push("Source " + n + " refers to a different question id than the answers file.");
          }
          if (typeof entry.label === "string" && entry.label !== ans.label) {
            warnings.push("Source " + n + " refers to a different question label than the answers file.");
          }
          var ansZone = Object.prototype.hasOwnProperty.call(ans, "zone") ? ans.zone : null;
          if (Object.prototype.hasOwnProperty.call(entry, "zone") && entry.zone !== ansZone) {
            warnings.push("Source " + n + " points to a different zone than the answers file.");
          }
        }
      }
      seen[n] = 1;
      byN[n] = String(entry.source);
    });
    return {zoneMap: zoneMap, byN: byN, warnings: warnings, count: Object.keys(byN).length};
  }
  function sourceTextForAnswer(answerIndex) {
    var pack = window.__fillSources;
    if (!pack || !pack.byN) return "";
    var text = pack.byN[answerIndex + 1];
    return typeof text === "string" ? text : "";
  }
  function patchWorker(code) {
    var from = "d.styles[t]={fontFamily:e.fallbackName,ascent:e.ascent,descent:e.descent,vertical:e.vertical}";
    var to = "d.styles[t]={fontFamily:e.fallbackName,ascent:e.ascent,descent:e.descent,vertical:e.vertical,pdfName:e.name,bold:!!(e.bold||e.black||/bold|black/i.test(e.name||\"\")),bbox:e.bbox}";
    if (code.indexOf("pdfName:e.name") >= 0) return code;
    if (code.indexOf(from) < 0) throw new Error("pdf.js ne contient pas le point d'insertion des noms de police");
    return code.split(from).join(to);
  }
  function fetchLib(url) {
    return window.fetch(url).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status + " sur " + url);
      return res.text();
    });
  }
  function runScript(code) {
    return new Promise(function (resolve, reject) {
      var blob = new Blob([code], {type: "text/javascript"});
      var url = URL.createObjectURL(blob);
      var script = document.createElement("script");
      script.onload = function () { URL.revokeObjectURL(url); resolve(); };
      script.onerror = function () { reject(new Error("Library execution was blocked")); };
      script.src = url;
      document.head.appendChild(script);
    });
  }

  function loadDecisionsRaw(mapId) {
    try {
      var raw = localStorage.getItem("pdffill-decisions:" + mapId);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (err) { return {}; }
  }
  function saveDecisions(mapId, decisions) {
    try { localStorage.setItem("pdffill-decisions:" + mapId, JSON.stringify(decisions)); }
    catch (err) {}
  }
  function loadPdfLibraries(onProgress) {
    var notify = typeof onProgress === "function" ? onProgress : function () {};
    notify("Getting ready…");
    return fetchLib(PDF_FILLER_CONFIG.pdfUrl).then(function (code) {
      return runScript(code);
    }).then(function () {
      notify("Getting ready…");
      return fetchLib(PDF_FILLER_CONFIG.workerUrl);
    }).then(function (code) {
      return runScript(patchWorker(code));
    }).then(function () {
      notify("Getting ready…");
      return fetchLib(PDF_FILLER_CONFIG.pdflibUrl);
    }).then(function (code) {
      return runScript(code);
    }).then(function () {
      if (typeof pdfjsLib === "undefined" || typeof PDFLib === "undefined") {
        throw new Error("PDF libraries did not load");
      }
      pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_FILLER_CONFIG.workerUrl;
      if (PDF_FILLER_CONFIG.standardFontDataUrl) {
        try { pdfjsLib.GlobalWorkerOptions.standardFontDataUrl = PDF_FILLER_CONFIG.standardFontDataUrl; } catch (err) {}
      }
      global.pdfjsLib = pdfjsLib;
      global.PDFLib = PDFLib;
      global.__libsReady = true;
      notify("PDF libraries ready.");
    });
  }
  /* ---------- Feedback for Gemini (cumulative CSV) ----------
   * One row per question. The reviewer loads the current file (the one kept
   * in the Gemini skill), the app adds this form's changes and writes the new
   * file. Rules (see gem/FEEDBACK.md):
   *   changed / filled  -> always replaces the row
   *   refused           -> replaces a refused row, never a changed/filled one
   *   accepted          -> never written
   */
  var FEEDBACK_COLUMNS = ["question", "correct_answer", "gemini_answer", "status", "updated", "form", "seen"];
  var FEEDBACK_STATUSES = {changed: 1, refused: 1, filled: 1};

  function feedbackKey(question) {
    return String(question || "")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  // RFC 4180 reader; also accepts ";" (Excel in French saves that way) and a BOM.
  function parseCsv(text) {
    text = String(text || "").replace(/^\uFEFF/, "");
    var firstLine = text.split(/\r?\n/, 1)[0] || "";
    var sep = (firstLine.split(";").length > firstLine.split(",").length) ? ";" : ",";
    var rows = [], row = [], field = "", quoted = false;
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      if (quoted) {
        if (c === '"') {
          if (text.charAt(i + 1) === '"') { field += '"'; i++; }
          else quoted = false;
        } else field += c;
      } else if (c === '"') quoted = true;
      else if (c === sep) { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text.charAt(i + 1) === "\n") i++;
        row.push(field); field = "";
        rows.push(row); row = [];
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (f) { return f.trim() !== ""; }); });
  }

  function csvField(value) {
    var s = String(value == null ? "" : value);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // Returns {rows} or {error}. An empty text is a new, empty file.
  function feedbackParse(text) {
    var table = parseCsv(text);
    if (!table.length) return {error: "This file is empty. Choose the feedback file kept in the Gemini skill."};
    var head = table[0].map(function (h) { return h.trim().toLowerCase(); });
    var at = {};
    FEEDBACK_COLUMNS.forEach(function (name) { at[name] = head.indexOf(name); });
    var missing = FEEDBACK_COLUMNS.filter(function (name) { return at[name] < 0; });
    if (missing.length) {
      return {error: "This is not a feedback file for Gemini (missing column: " + missing.join(", ") + ")."};
    }
    var rows = [];
    for (var i = 1; i < table.length; i++) {
      var r = {};
      FEEDBACK_COLUMNS.forEach(function (name) { r[name] = (table[i][at[name]] || "").trim(); });
      if (!r.question) continue;
      r.status = r.status.toLowerCase();
      if (!FEEDBACK_STATUSES[r.status]) continue;
      r.seen = parseInt(r.seen, 10) || 1;
      rows.push(r);
    }
    return {rows: rows};
  }

  // entries: [{question, status, correct_answer, gemini_answer}] from this form.
  function feedbackMerge(oldRows, entries, form, now) {
    var byKey = {};
    var order = [];
    (oldRows || []).forEach(function (r) {
      var k = feedbackKey(r.question);
      if (!k) return;
      if (!byKey[k]) order.push(k);
      byKey[k] = r;
    });
    var summary = {added: 0, updated: 0, kept: 0, unchanged: 0};
    (entries || []).forEach(function (e) {
      var k = feedbackKey(e.question);
      if (!k || !FEEDBACK_STATUSES[e.status]) return;
      var next = {
        question: e.question, correct_answer: e.correct_answer || "", gemini_answer: e.gemini_answer || "",
        status: e.status, updated: now, form: form, seen: 1
      };
      var r = byKey[k];
      if (!r) {
        byKey[k] = next;
        order.push(k);
        summary.added += 1;
        return;
      }
      // The same form loaded twice: nothing new, do not count it again.
      if (r.form === form && r.status === next.status &&
          r.correct_answer === next.correct_answer && r.gemini_answer === next.gemini_answer) {
        summary.unchanged += 1;
        return;
      }
      next.seen = (parseInt(r.seen, 10) || 1) + 1;
      if (next.status === "refused" && r.status !== "refused") {
        // A refusal never erases a known good answer.
        r.seen = next.seen;
        summary.kept += 1;
        return;
      }
      byKey[k] = next;
      summary.updated += 1;
    });
    var rows = order.map(function (k) { return byKey[k]; });
    rows.sort(function (a, b) { return feedbackKey(a.question) < feedbackKey(b.question) ? -1 : 1; });
    return {rows: rows, summary: summary};
  }

  // UTF-8 BOM so Excel shows accents correctly; Gemini ignores it.
  function feedbackToCsv(rows) {
    var lines = [FEEDBACK_COLUMNS.join(",")];
    (rows || []).forEach(function (r) {
      lines.push(FEEDBACK_COLUMNS.map(function (name) { return csvField(r[name]); }).join(","));
    });
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  global.PDF_FILLER_CONFIG = PDF_FILLER_CONFIG;
  global.cacheDb = cacheDb;
  global.cachePut = cachePut;
  global.cacheDel = cacheDel;
  global.cacheAll = cacheAll;
  global.cacheClear = cacheClear;
  global.clearDecisionStorage = clearDecisionStorage;
  global.bytesOf = bytesOf;
  global.textOf = textOf;
  global.fileOf = fileOf;
  global.byteSize = byteSize;
  global.asBytes = asBytes;
  global.crc32 = crc32;
  global.buildZip = buildZip;
  global.saveBlob = saveBlob;
  global.feedbackKey = feedbackKey;
  global.feedbackParse = feedbackParse;
  global.feedbackMerge = feedbackMerge;
  global.feedbackToCsv = feedbackToCsv;
  global.extractJsonText = extractJsonText;
  global.answersData = answersData;
  global.answersZoneMap = answersZoneMap;
  global.mapSourcesDoc = mapSourcesDoc;
  global.sourceTextForAnswer = sourceTextForAnswer;
  global.loadDecisionsRaw = loadDecisionsRaw;
  global.saveDecisions = saveDecisions;
  global.patchWorker = patchWorker;
  global.fetchLib = fetchLib;
  global.runScript = runScript;
  global.loadPdfLibraries = loadPdfLibraries;
}


function prepareModuleFactory() {
  "use strict";
var DETECTOR_VERSION = "zones-js-1";
  var BOX_GLYPHS = "☐☑☒□▢❑❒❏❐◻⬜○◯❍";
  var CHECK_GLYPHS = "☑☒✓✔✗✘xX";
  var FILL_CHARS = "_.…";
  var DATE_JOINERS = "/-";
  var PRIORITY = {widget: 0, glyph: 1, square: 1, circle: 1, bracket: 1, comb: 2,
    fill: 3, label_space: 4, cell: 5, shaded: 6, underline: 7, blank: 8};
  var KIND_FR = {check: "case", text: "texte", any: "case ou texte"};
  var CTX_ORDER = ["row", "col", "left", "above", "right", "tooltip", "field_name"];
  var COLORS = {check: [0.95, 0.4, 0], text: [0, 0.35, 0.9], any: [0.55, 0, 0.7]};
  var TAG_COLOR = [0.8, 0, 0.4];

  function rect(x0, y0, x1, y1) {
    if (x1 < x0) { var tx = x0; x0 = x1; x1 = tx; }
    if (y1 < y0) { var ty = y0; y0 = y1; y1 = ty; }
    return {x0: x0, y0: y0, x1: x1, y1: y1};
  }
  function rw(r) { return r.x1 - r.x0; }
  function rh(r) { return r.y1 - r.y0; }
  function area(r) { return Math.max(rw(r), 0) * Math.max(rh(r), 0); }
  function empty(r) { return rw(r) <= 0 || rh(r) <= 0; }
  function contains(r, x, y) { return r.x0 <= x && x <= r.x1 && r.y0 <= y && y <= r.y1; }
  function intersection(a, b) {
    return {x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1)};
  }
  function expand(r, dx0, dy0, dx1, dy1) {
    return rect(r.x0 + dx0, r.y0 + dy0, r.x1 + dx1, r.y1 + dy1);
  }
  function round2(v) { return Math.round(v * 100) / 100; }
  function rlist(r) { return [round2(r.x0), round2(r.y0), round2(r.x1), round2(r.y1)]; }
  function clone(r) { return {x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1}; }

  function widthFactor(ch) {
    if (ch === " " || ch === "\t" || ch === "\u00a0") return 0.33;
    if (ch === "_" || ch === "—" || ch === "–") return 0.5;
    if (ch === "." || ch === "," || ch === ":" || ch === ";" || ch === "'" || ch === "!" || ch === "|") return 0.28;
    if (ch === "i" || ch === "l" || ch === "I" || ch === "j" || ch === "f" || ch === "t" || ch === "r") return 0.33;
    if (ch === "-" || ch === "/" || ch === "\\" || ch === "(" || ch === ")" || ch === "[" || ch === "]") return 0.35;
    if (ch === "m" || ch === "w" || ch === "M" || ch === "W" || ch === "G" || ch === "@") return 0.85;
    if (BOX_GLYPHS.indexOf(ch) >= 0) return 0.9;
    return 0.56;
  }

  function luminance(rgb) {
    if (!rgb) return 1;
    return 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
  }

  function multiply(m1, m2) {
    return [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
    ];
  }
  function applyPoint(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }
  function pdfToDown(x, y, H) { return [x, H - y]; }

  function paintKind(op, OPS) {
    if (op === OPS.stroke || op === OPS.closeStroke) return "stroke";
    if (op === OPS.fill || op === OPS.eoFill) return "fill";
    if (op === OPS.fillStroke || op === OPS.eoFillStroke ||
        op === OPS.closeFillStroke || op === OPS.closeEOFillStroke) return "both";
    return "";
  }

  function readVectors(fnArray, argsArray, OPS, H) {
    var hs = [], vs = [], rects = [], smalls = [], diagonals = [], images = [];
    var g = {ctm: [1, 0, 0, 1, 0, 0], fill: [0, 0, 0]};
    var stack = [];
    var pending = null;
    function paintPending(kind) {
      if (!pending || !kind) { pending = null; return; }
      var saved = g.ctm;
      g.ctm = pending.ctm;
      consume(pending.ops, pending.coords, kind);
      g.ctm = saved;
      pending = null;
    }

    function downPoint(x, y) {
      var p = applyPoint(g.ctm, x, y);
      return pdfToDown(p[0], p[1], H);
    }
    function downRect(x, y, w, h) {
      var pts = [downPoint(x, y), downPoint(x + w, y), downPoint(x, y + h), downPoint(x + w, y + h)];
      var x0 = pts[0][0], x1 = x0, y0 = pts[0][1], y1 = y0;
      for (var i = 1; i < 4; i++) {
        if (pts[i][0] < x0) x0 = pts[i][0];
        if (pts[i][0] > x1) x1 = pts[i][0];
        if (pts[i][1] < y0) y0 = pts[i][1];
        if (pts[i][1] > y1) y1 = pts[i][1];
      }
      return rect(x0, y0, x1, y1);
    }
    function pushHV(r, stroked, fill) {
      var w = rw(r), h = rh(r);
      if (h <= 1.8 && w > 1.8) hs.push([r.x0, r.x1, (r.y0 + r.y1) / 2]);
      else if (w <= 1.8 && h > 1.8) vs.push([(r.x0 + r.x1) / 2, r.y0, r.y1]);
      else if (5 <= w && w <= 16 && 5 <= h && h <= 16 && Math.abs(w - h) <= 2.5) {
        if (stroked || (fill && luminance(fill) > 0.35)) smalls.push(["square", r]);
      } else if (w > 1.8 && h > 1.8) {
        rects.push({rect: r, stroked: stroked, fill: fill});
        if (stroked) {
          hs.push([r.x0, r.x1, r.y0]); hs.push([r.x0, r.x1, r.y1]);
          vs.push([r.x0, r.y0, r.y1]); vs.push([r.x1, r.y0, r.y1]);
        }
      }
    }
    function pushLine(x0, y0, x1, y1) {
      var a = downPoint(x0, y0), b = downPoint(x1, y1);
      var dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
      if (dy < 1 && dx > 1.8) hs.push([Math.min(a[0], b[0]), Math.max(a[0], b[0]), (a[1] + b[1]) / 2]);
      else if (dx < 1 && dy > 1.8) vs.push([(a[0] + b[0]) / 2, Math.min(a[1], b[1]), Math.max(a[1], b[1])]);
      else if (dx > 1.5 && dy > 1.5) diagonals.push(rect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])));
    }
    function consume(pathOps, coords, kind) {
      var stroked = kind === "stroke" || kind === "both";
      var filled = kind === "fill" || kind === "both";
      var fill = filled ? g.fill.slice() : null;
      var ci = 0, cx = 0, cy = 0, sx = 0, sy = 0, pen = false;
      var sub = [], curves = 0;
      function flush() {
        if (!sub.length) { curves = 0; return; }
        var xs = sub.map(function (p) { return p[0]; });
        var ys = sub.map(function (p) { return p[1]; });
        var bb = downRect(Math.min.apply(null, xs), Math.min.apply(null, ys),
          Math.max.apply(null, xs) - Math.min.apply(null, xs),
          Math.max.apply(null, ys) - Math.min.apply(null, ys));
        var smallBox = rw(bb) >= 5 && rw(bb) <= 16 && rh(bb) >= 5 && rh(bb) <= 16 && Math.abs(rw(bb) - rh(bb)) <= 2.5;
        if (smallBox && (stroked || (fill && luminance(fill) > 0.35))) {
          smalls.push([curves ? "circle" : "square", bb]);
        } else if (curves && rw(bb) > 12 && rh(bb) > 6 && (stroked || fill)) {
          rects.push({rect: bb, stroked: stroked, fill: fill});
          if (stroked) {
            hs.push([bb.x0, bb.x1, bb.y0]); hs.push([bb.x0, bb.x1, bb.y1]);
            vs.push([bb.x0, bb.y0, bb.y1]); vs.push([bb.x1, bb.y0, bb.y1]);
          }
        }
        sub = []; curves = 0;
      }
      for (var p = 0; p < pathOps.length; p++) {
        var code = pathOps[p];
        if (code === OPS.rectangle) {
          flush();
          pushHV(downRect(coords[ci], coords[ci + 1], coords[ci + 2], coords[ci + 3]), stroked, fill);
          ci += 4;
        } else if (code === OPS.moveTo) {
          flush();
          cx = sx = coords[ci]; cy = sy = coords[ci + 1]; ci += 2;
          sub.push([cx, cy]); pen = true;
        } else if (code === OPS.lineTo) {
          var nx = coords[ci], ny = coords[ci + 1]; ci += 2;
          if (pen) pushLine(cx, cy, nx, ny);
          cx = nx; cy = ny; sub.push([cx, cy]); pen = true;
        } else if (code === OPS.curveTo) {
          curves++;
          sub.push([coords[ci], coords[ci + 1]], [coords[ci + 2], coords[ci + 3]], [coords[ci + 4], coords[ci + 5]]);
          cx = coords[ci + 4]; cy = coords[ci + 5]; ci += 6; pen = true;
        } else if (code === OPS.curveTo2 || code === OPS.curveTo3) {
          curves++;
          sub.push([coords[ci], coords[ci + 1]], [coords[ci + 2], coords[ci + 3]]);
          cx = coords[ci + 2]; cy = coords[ci + 3]; ci += 4; pen = true;
        } else if (code === OPS.closePath) {
          if (pen) pushLine(cx, cy, sx, sy);
          cx = sx; cy = sy; pen = false;
          flush();
        }
      }
      flush();
    }

    for (var i = 0; i < fnArray.length; i++) {
      var fn = fnArray[i];
      if (fn === OPS.save) stack.push({ctm: g.ctm.slice(), fill: g.fill.slice()});
      else if (fn === OPS.restore) g = stack.length ? stack.pop() : {ctm: [1, 0, 0, 1, 0, 0], fill: [0, 0, 0]};
      else if (fn === OPS.transform) g.ctm = multiply(g.ctm, argsArray[i]);
      else if (fn === OPS.setFillRGBColor) {
        var c = argsArray[i];
        g.fill = [c[0] / 255, c[1] / 255, c[2] / 255];
      } else if (fn === OPS.setFillGray) {
        var gy = argsArray[i][0];
        if (gy > 1) gy = gy / 255;
        g.fill = [gy, gy, gy];
      }       else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
        images.push(downRect(0, 0, 1, 1));
      } else if (fn === OPS.constructPath) {
        var ops = argsArray[i][0], coords = argsArray[i][1];
        var startsNew = ops.length && (ops[0] === OPS.moveTo || ops[0] === OPS.rectangle);
        if (pending && !startsNew) {
          pending.ops = pending.ops.concat(ops);
          var merged = new Array(pending.coords.length + coords.length);
          for (var a = 0; a < pending.coords.length; a++) merged[a] = pending.coords[a];
          for (var b = 0; b < coords.length; b++) merged[pending.coords.length + b] = coords[b];
          pending.coords = merged;
        } else pending = {ops: ops, coords: coords, ctm: g.ctm.slice()};
      } else if (fn === OPS.clip || fn === OPS.eoClip || fn === OPS.endPath) {
        pending = null;
      } else {
        var kind = paintKind(fn, OPS);
        if (kind) paintPending(kind);
      }
    }
    return {
      hs: mergeCollinear(hs, true),
      vs: mergeCollinear(vs, false),
      rects: rects,
      smalls: smalls,
      diagonals: diagonals,
      images: images
    };
  }

  function mergeCollinear(segs, horizontal) {
    var gap = 4, tol = 0.8, norm = [], i;
    for (i = 0; i < segs.length; i++) {
      var s = segs[i];
      norm.push(horizontal ? [s[2], s[0], s[1]] : [s[0], s[1], s[2]]);
    }
    norm.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var out = [];
    for (i = 0; i < norm.length; i++) {
      var c = norm[i][0], a0 = norm[i][1], a1 = norm[i][2];
      var last = out.length ? out[out.length - 1] : null;
      if (last && Math.abs(last[0] - c) <= tol && a0 <= last[2] + gap && a1 >= last[1] - gap) {
        if (a0 < last[1]) last[1] = a0;
        if (a1 > last[2]) last[2] = a1;
      } else out.push([c, a0, a1]);
    }
    var merged = [];
    for (i = 0; i < out.length; i++) merged.push(horizontal ? [out[i][1], out[i][2], out[i][0]] : out[i]);
    return merged;
  }

  function clusterLines(segs, crossIdx, a0Idx, a1Idx) {
    var tol = 1.2, overlapPad = 2, n = segs.length;
    if (!n) return {coords: [], spansAt: {}};
    var parent = [], i;
    for (i = 0; i < n; i++) parent.push(i);
    function find(k) {
      while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; }
      return k;
    }
    function union(a, b) { var ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; }
    var normed = [];
    for (i = 0; i < n; i++) {
      var seg = segs[i], c = seg[crossIdx], a0 = seg[a0Idx], a1 = seg[a1Idx];
      if (a0 > a1) { var tmp = a0; a0 = a1; a1 = tmp; }
      normed.push([c, a0, a1]);
    }
    var order = [];
    for (i = 0; i < n; i++) order.push(i);
    order.sort(function (a, b) { return normed[a][0] - normed[b][0]; });
    for (var ii = 0; ii < n; ii++) {
      var ia = order[ii], ci = normed[ia][0], a0i = normed[ia][1], a1i = normed[ia][2];
      for (var jj = ii + 1; jj < n; jj++) {
        var ib = order[jj], cj = normed[ib][0];
        if (cj - ci > tol) break;
        if (a0i <= normed[ib][2] + overlapPad && normed[ib][1] <= a1i + overlapPad) union(ia, ib);
      }
    }
    var groups = {};
    for (i = 0; i < n; i++) {
      var root = find(i);
      if (!groups[root]) groups[root] = [];
      groups[root].push(i);
    }
    var lines = [];
    for (var key in groups) {
      if (!Object.prototype.hasOwnProperty.call(groups, key)) continue;
      var idxs = groups[key], num = 0, den = 0, spans = [];
      for (var q = 0; q < idxs.length; q++) {
        var part = normed[idxs[q]];
        var length = Math.max(part[2] - part[1], 0.01);
        num += part[0] * length; den += length;
        spans.push([part[1], part[2]]);
      }
      lines.push([num / den, spans]);
    }
    lines.sort(function (a, b) { return a[0] - b[0]; });
    var coords = [], spansAt = {};
    for (i = 0; i < lines.length; i++) { coords.push(lines[i][0]); spansAt[i] = lines[i][1]; }
    return {coords: coords, spansAt: spansAt};
  }

  function gridCells(hs, vs, pageWidth, pageHeight) {
    var v = clusterLines(vs, 0, 1, 2);
    var h = clusterLines(hs, 2, 0, 1);
    var xs = v.coords, ys = h.coords;
    if (xs.length < 2 || ys.length < 2) return [];
    function covered(spans, a, b) {
      for (var i = 0; i < spans.length; i++) if (spans[i][0] <= a + 2 && spans[i][1] >= b - 2) return true;
      return false;
    }
    var nx = xs.length - 1, ny = ys.length - 1, total = nx * ny, parent = [], p;
    for (p = 0; p < total; p++) parent.push(p);
    function find(k) {
      while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; }
      return k;
    }
    function union(a, b) { var ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; }
    var j, i;
    for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) {
      var k = j * nx + i;
      if (i + 1 < nx && !covered(v.spansAt[i + 1], ys[j], ys[j + 1])) union(k, k + 1);
      if (j + 1 < ny && !covered(h.spansAt[j + 1], xs[i], xs[i + 1])) union(k, k + nx);
    }
    var groups = {};
    for (p = 0; p < total; p++) {
      var root = find(p);
      if (!groups[root]) groups[root] = [];
      groups[root].push(p);
    }
    var pageArea = pageWidth * pageHeight, cells = [];
    for (var gk in groups) {
      if (!Object.prototype.hasOwnProperty.call(groups, gk)) continue;
      var ks = groups[gk], i0 = nx, i1 = -1, j0 = ny, j1 = -1, e;
      for (e = 0; e < ks.length; e++) {
        var col = ks[e] % nx, row = Math.floor(ks[e] / nx);
        if (col < i0) i0 = col; if (col > i1) i1 = col;
        if (row < j0) j0 = row; if (row > j1) j1 = row;
      }
      if (ks.length !== (i1 - i0 + 1) * (j1 - j0 + 1)) continue;
      var closed = true, rj, ci;
      for (rj = j0; rj <= j1; rj++) {
        if (!covered(v.spansAt[i0], ys[rj], ys[rj + 1]) || !covered(v.spansAt[i1 + 1], ys[rj], ys[rj + 1])) { closed = false; break; }
      }
      for (ci = i0; closed && ci <= i1; ci++) {
        if (!covered(h.spansAt[j0], xs[ci], xs[ci + 1]) || !covered(h.spansAt[j1 + 1], xs[ci], xs[ci + 1])) closed = false;
      }
      if (!closed) continue;
      var cell = rect(xs[i0], ys[j0], xs[i1 + 1], ys[j1 + 1]);
      if (rw(cell) < 6 || rh(cell) < 6 || area(cell) > 0.35 * pageArea) continue;
      cells.push(cell);
    }
    return cells;
  }

  // MuPDF ascender/descender for the base-14 fonts. pdf.js replaces them with a
  // generic sans (ascent 0.718) and drops the name unless the worker is patched.
  var BASE14 = {
    "Helvetica": [1.075, -0.299], "Helvetica-Bold": [1.07, -0.307],
    "Helvetica-Oblique": [1.07, -0.284], "Helvetica-BoldOblique": [1.073, -0.309],
    "Times-Roman": [1.053, -0.281], "Times-Bold": [1.044, -0.341],
    "Times-Italic": [0.951, -0.27], "Times-BoldItalic": [0.972, -0.324],
    "Courier": [0.932, -0.317], "Courier-Bold": [1.007, -0.393],
    "Courier-Oblique": [0.92, -0.317], "Courier-BoldOblique": [0.997, -0.393],
    "Symbol": [1.01, -0.293], "ZapfDingbats": [0.819, -0.144]
  };

  function fontMetrics(style) {
    style = style || {};
    var name = String(style.pdfName || "").replace(/^[A-Z]{6}\+/, "");
    var fromBbox = null;
    var bbox = style.bbox;
    if (bbox && bbox.length === 4 && Math.abs(bbox[3]) > 3) {
      var ascent = bbox[3] / 1000, descent = bbox[1] / 1000;
      if (ascent > 0.4 && ascent < 2.2 && descent > -1.5 && descent < 0.2) fromBbox = {ascent: ascent, descent: descent};
    }
    // 0.9052734375 is pdf.js's generic sans, used when the embedded font has no ascent.
    // The FontBBox is still the value PyMuPDF reports for those fonts.
    var genericSans = Math.abs((style.ascent || 0) - 0.9052734375) < 1e-6;
    if (genericSans && fromBbox) return fromBbox;
    if (BASE14[name] && !fromBbox) return {ascent: BASE14[name][0], descent: BASE14[name][1]};
    if (style.ascent) return {ascent: style.ascent, descent: style.descent == null ? -0.2 : style.descent};
    if (fromBbox) return fromBbox;
    return {ascent: 0.8, descent: -0.2};
  }

  function readText(textContent, H) {
    var styles = textContent.styles || {};
    var items = textContent.items || [];
    var lines = [];
    var current = null;
    function pushChar(line, ch) { line.push(ch); }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.str) continue;
      var tr = it.transform || [1, 0, 0, 1, 0, 0];
      var size = Math.hypot(tr[0], tr[1]) || it.height || 10;
      if (Math.abs(tr[1]) > 0.15 * size) continue;
      var style = styles[it.fontName] || {ascent: 0.8, descent: -0.2};
      var metrics = fontMetrics(style);
      var oy = H - tr[5];
      var bold = !!(style.bold) || /bold|black/i.test(style.pdfName || "") || /bold/i.test(style.fontFamily || "");
      var factors = [];
      var sum = 0;
      var s;
      for (s = 0; s < it.str.length; s++) {
        var f = widthFactor(it.str.charAt(s));
        factors.push(f); sum += f;
      }
      if (!sum) continue;
      var scale = it.width / sum;
      var x = tr[4];
      if (!current || Math.abs(current.oy - oy) > 2) {
        current = {oy: oy, chars: []};
        lines.push(current);
      }
      for (s = 0; s < it.str.length; s++) {
        var w = factors[s] * scale;
        var ch = it.str.charAt(s);
        var y0 = oy - metrics.ascent * size;
        var y1 = oy - metrics.descent * size;
        pushChar(current.chars, {c: ch, x0: x, y0: y0, x1: x + w, y1: y1, oy: oy, size: size, bold: bold});
        x += w;
      }
      if (it.hasEOL) current = null;
    }
    var out = [];
    for (var L = 0; L < lines.length; L++) {
      var chars = lines[L].chars.slice().sort(function (a, b) { return a.x0 - b.x0; });
      if (chars.length) out.push(chars);
    }
    return out;
  }

  function word(chars, box) {
    var text = "", i;
    for (i = 0; i < chars.length; i++) text += chars[i].c;
    var x0 = chars[0].x0, x1 = chars[0].x1, y0 = chars[0].y0, y1 = chars[0].y1;
    for (i = 1; i < chars.length; i++) {
      if (chars[i].x0 < x0) x0 = chars[i].x0;
      if (chars[i].x1 > x1) x1 = chars[i].x1;
      if (chars[i].y0 < y0) y0 = chars[i].y0;
      if (chars[i].y1 > y1) y1 = chars[i].y1;
    }
    var size = chars[0].size;
    return {
      text: text, x0: x0, y0: y0, x1: x1, y1: y1, oy: chars[0].oy, size: size,
      bold: chars[0].bold, is_box: !!box,
      cx: (x0 + x1) / 2,
      cy: chars[0].oy - 0.35 * size,
      filler: text.length >= 3 && text.split("").every(function (c) {
        return FILL_CHARS.indexOf(c) >= 0 || DATE_JOINERS.indexOf(c) >= 0;
      })
    };
  }

  function wordsOf(lines) {
    var words = [];
    for (var L = 0; L < lines.length; L++) {
      var chars = lines[L], cur = [], prev = null, i;
      for (i = 0; i < chars.length; i++) {
        var c = chars[i], ch = c.c;
        var gap = prev && c.x0 - prev.x1 > 0.35 * c.size;
        if (ch === " " || ch === "\t" || ch === "\u00a0" || BOX_GLYPHS.indexOf(ch) >= 0 || gap || (prev && BOX_GLYPHS.indexOf(prev.c) >= 0)) {
          if (cur.length) words.push(word(cur));
          cur = [];
        }
        if (BOX_GLYPHS.indexOf(ch) >= 0) words.push(word([c], true));
        else if (ch !== " " && ch !== "\t" && ch !== "\u00a0") cur.push(c);
        prev = c;
      }
      if (cur.length) words.push(word(cur));
    }
    return words;
  }

  function textOf(words) {
    return words.map(function (w) { return w.text; }).join(" ").trim();
  }

  function median(values) {
    if (!values.length) return 10;
    var s = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    if (s.length % 2) return s[mid];
    return (s[mid - 1] + s[mid]) / 2;
  }

  function inside(w, r, pad) {
    if (pad === undefined) pad = 0.5;
    var mid = (w.y0 + w.y1) / 2;
    return r.x0 - pad <= w.cx && w.cx <= r.x1 + pad && r.y0 - pad <= mid && mid <= r.y1 + pad;
  }
  function vOverlap(a, b) { return Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)); }

  function charRuns(lines) {
    var fills = [], brackets = [];
    for (var L = 0; L < lines.length; L++) {
      var chars = lines[L], n = chars.length, i = 0;
      while (i < n) {
        var c = chars[i].c;
        if (FILL_CHARS.indexOf(c) >= 0) {
          var j = i;
          while (j + 1 < n && chars[j + 1].x0 - chars[j].x1 < 0.6 * chars[j].size &&
              (FILL_CHARS.indexOf(chars[j + 1].c) >= 0 ||
               (DATE_JOINERS.indexOf(chars[j + 1].c) >= 0 && j + 2 < n && FILL_CHARS.indexOf(chars[j + 2].c) >= 0))) j++;
          var run = chars.slice(i, j + 1);
          var unders = 0, dots = 0, k;
          for (k = 0; k < run.length; k++) {
            if (run[k].c === "_") unders++;
            if (run[k].c === ".") dots++;
            if (run[k].c === "…") dots += 3;
          }
          if (unders >= 3 || dots >= 5) {
            var size = 0, oy = run[0].oy;
            for (k = 0; k < run.length; k++) if (run[k].size > size) size = run[k].size;
            fills.push({rect: rect(run[0].x0, oy - 1.05 * size, run[run.length - 1].x1, oy + 1), size: size, oy: oy});
          }
          i = j + 1;
          continue;
        }
        if (c === "[" || c === "(") {
          var close = c === "[" ? "]" : ")";
          j = i + 1;
          var inner = [];
          while (j < n && chars[j].c !== close && j - i <= 6) { inner.push(chars[j].c); j++; }
          if (j < n && chars[j].c === close) {
            var content = inner.join("").trim();
            var gap = chars[j].x0 - chars[i].x1;
            var width = chars[j].x1 - chars[i].x0;
            var blank = (inner.length && !content) || (!inner.length && gap >= 3);
            var ticked = CHECK_GLYPHS.indexOf(content) >= 0 && content.length === 1;
            if ((blank || ticked) && width >= 4 && width <= 30) {
              brackets.push({
                rect: rect(chars[i].x0, Math.min(chars[i].y0, chars[j].y0), chars[j].x1, Math.max(chars[i].y1, chars[j].y1)),
                checked: ticked
              });
              i = j + 1;
              continue;
            }
          }
        }
        i++;
      }
    }
    return {fills: fills, brackets: brackets};
  }

  function gridNeighbor(cell, cells, dir) {
    var best = null, bestGap = null, i;
    for (i = 0; i < cells.length; i++) {
      var c = cells[i];
      if (c === cell) continue;
      var gap;
      if (dir > 0) {
        if (c.x0 < cell.x1 - 2) continue;
        gap = c.x0 - cell.x1;
      } else {
        if (cell.x0 < c.x1 - 2) continue;
        gap = cell.x0 - c.x1;
      }
      if (gap > 8) continue;
      if (vOverlap(cell, c) < 0.55 * Math.min(rh(cell), rh(c))) continue;
      if (best === null || gap < bestGap - 0.5 || (Math.abs(gap - bestGap) <= 0.5 && c.y0 < best.y0)) {
        best = c; bestGap = gap;
      }
    }
    return best;
  }

  function columnTitleAbove(cell, cells, wordsIn) {
    var above = null, bestGap = null, i;
    for (i = 0; i < cells.length; i++) {
      var c = cells[i];
      if (Math.abs(c.x0 - cell.x0) > 8 || Math.abs(c.x1 - cell.x1) > 8) continue;
      var gap = cell.y0 - c.y1;
      if (gap < -1 || gap > 36) continue;
      if (above === null || gap < bestGap) { above = c; bestGap = gap; }
    }
    if (!above) return false;
    var title = textOf(wordsIn(above)).trim();
    if (!title || title.charAt(title.length - 1) === ":") return false;
    var left = gridNeighbor(above, cells, -1);
    if (left) {
      var leftTxt = textOf(wordsIn(left)).trim();
      if (leftTxt.charAt(leftTxt.length - 1) === ":") return false;
    }
    return true;
  }

  function dropColonResidues(cands, cells, wordsIn) {
    var drop = [];
    var residues = cands.filter(function (z) { return z.colon_residue && z.parent_cell; });
    residues.forEach(function (z) {
      var parent = z.parent_cell;
      var sib = gridNeighbor(parent, cells, 1);
      if (!sib) return;
      var ws = wordsIn(sib);
      if (!ws.length) {
        if (columnTitleAbove(sib, cells, wordsIn)) return;
        drop.push(z);
        return;
      }
      ws.sort(function (a, b) { return a.y0 - b.y0 || a.x0 - b.x0; });
      var oy = ws[ws.length - 1].oy;
      var lastLine = ws.filter(function (w) { return Math.abs(w.oy - oy) <= 2.5; });
      var label = textOf(lastLine.slice().sort(function (a, b) { return a.x0 - b.x0; }));
      if (label.charAt(label.length - 1) !== ":") return;
      var lx1 = Math.max.apply(null, lastLine.map(function (w) { return w.x1; }));
      var rightGap = sib.x1 - lx1;
      if (rightGap < 30) return;
      var leftShare = rw(z.rect) / Math.max(rw(parent), 1);
      if (leftShare <= 0.65 && rw(z.rect) < 0.85 * rightGap) drop.push(z);
    });
    return cands.filter(function (z) {
      if (drop.indexOf(z) >= 0) return false;
      delete z.colon_residue;
      delete z.parent_cell;
      return true;
    });
  }

  function boxFromGlyph(w) {
    var side = Math.min(w.x1 - w.x0, 0.75 * w.size);
    return rect(w.cx - side / 2, w.oy - side, w.cx + side / 2, w.oy);
  }

  function zone(shape, kind, r, extra) {
    var z = {shape: shape, kind: kind, rect: clone(r)};
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) z[k] = extra[k];
    return z;
  }

  function dedupe(cands) {
    cands.sort(function (a, b) {
      return PRIORITY[a.shape] - PRIORITY[b.shape] || a.rect.y0 - b.rect.y0 || a.rect.x0 - b.rect.x0;
    });
    var kept = [];
    for (var i = 0; i < cands.length; i++) {
      var z = cands[i], r = z.rect, a = Math.max(area(r), 0.01), clash = false;
      for (var k = 0; k < kept.length; k++) {
        var inter = intersection(r, kept[k].rect);
        if (empty(inter)) continue;
        var ia = rw(inter) * rh(inter);
        var karea = Math.max(area(kept[k].rect), 0.01);
        if (ia > 0.3 * Math.min(a, karea)) { clash = true; break; }
      }
      if (!clash) kept.push(z);
    }
    return kept;
  }

  function mergeContinuations(zones, words) {
    var lines = zones.filter(function (z) { return z.shape === "fill" || z.shape === "underline"; });
    lines.sort(function (a, b) { return a.rect.y0 - b.rect.y0 || a.rect.x0 - b.rect.x0; });
    var absorbed = [];
    for (var i = 0; i < lines.length; i++) {
      var a = lines[i];
      if (absorbed.indexOf(a) >= 0) continue;
      var last = a.rect;
      for (var j = i + 1; j < lines.length; j++) {
        var b = lines[j], r = b.rect;
        if (absorbed.indexOf(b) >= 0 || Math.abs(r.x1 - last.x1) > 20 || !(0 < r.y1 - last.y1 && r.y1 - last.y1 <= 2.6 * Math.max(rh(last), 8))) continue;
        var bandWords = words.filter(function (w) {
          return r.y0 - 2 <= w.cy && w.cy <= r.y1 + 2 && w.x1 <= r.x0 + 1 && r.x0 - w.x1 < 200 && !w.filler;
        });
        if (bandWords.length) continue;
        if (!a.extra) a.extra = [];
        a.extra.push(clone(r));
        absorbed.push(b);
        last = r;
      }
    }
    return zones.filter(function (z) { return absorbed.indexOf(z) < 0; });
  }

  function phrase(words, start, direction, limit, stopRects) {
    var out = [start];
    var pool = words.slice().sort(function (a, b) { return direction < 0 ? b.x0 - a.x0 : a.x0 - b.x0; });
    for (var i = 0; i < pool.length; i++) {
      var w = pool[i];
      if (w === start || out.indexOf(w) >= 0) continue;
      var edge = out[out.length - 1];
      var gap = direction < 0 ? edge.x0 - w.x1 : w.x0 - edge.x1;
      if (gap < -1) continue;
      if (gap > 2.2 * Math.max(w.size, edge.size)) break;
      var lo = direction < 0 ? w.x1 : edge.x1;
      var hi = direction < 0 ? edge.x0 : w.x0;
      var blocked = stopRects.some(function (s) {
        var mx = (s.x0 + s.x1) / 2;
        return lo - 1 < mx && mx < hi + 1;
      });
      if (blocked) break;
      out.push(w);
      var len = 0;
      for (var k = 0; k < out.length; k++) len += out[k].text.length + 1;
      if (len > limit) break;
    }
    if (direction < 0) out.reverse();
    return textOf(out);
  }

  function addContext(zones, words, cells) {
    var rects = zones.map(function (z) { return z.rect; });
    var free = words.filter(function (w) {
      return !w.filler && !rects.some(function (r) { return inside(w, r, 0.2); });
    });
    zones.forEach(function (z) {
      var r = z.rect;
      var cy = (r.y0 + r.y1) / 2;
      var band = rh(r) <= 20 ? [cy - 5, cy + 5] : [r.y0, Math.min(r.y1, r.y0 + 16)];
      var same = free.filter(function (w) { return band[0] - 1 <= w.cy && w.cy <= band[1] + 1; });
      var others = rects.filter(function (o) { return o !== r && o.y0 - 2 <= cy && cy <= o.y1 + 2; });
      var ctx = {};
      var left = same.filter(function (w) { return w.x1 <= r.x0 + 1 && r.x0 - w.x1 <= 250; });
      if (left.length) ctx.left = phrase(left, left.reduce(function (a, b) { return a.x1 > b.x1 ? a : b; }), -1, 90, others);
      var right = same.filter(function (w) { return w.x0 >= r.x1 - 1 && w.x0 - r.x1 <= (z.kind === "check" ? 25 : 12); });
      if (right.length) {
        var rightPool = right.concat(same.filter(function (w) { return w.x0 > r.x1; }));
        ctx.right = phrase(rightPool, right.reduce(function (a, b) { return a.x0 < b.x0 ? a : b; }), 1, 70, others);
      }
      var above = free.filter(function (w) {
        return w.y1 <= r.y0 + 1 && r.y0 - w.y1 <= 24 && w.x1 > r.x0 - 4 && w.x0 < r.x1 + 4;
      });
      if (above.length) {
        var ly = Math.max.apply(null, above.map(function (w) { return w.oy; }));
        ctx.above = textOf(above.filter(function (w) { return Math.abs(w.oy - ly) <= 2.5; }).sort(function (a, b) { return a.x0 - b.x0; })).slice(0, 90);
      }
      var line = free.filter(function (w) { return band[0] - 1 <= w.cy && w.cy <= band[1] + 1; }).sort(function (a, b) { return a.x0 - b.x0; });
      if (line.length) ctx.line = textOf(line).slice(0, 160);
      var cell = null, bestA = Infinity;
      for (var i = 0; i < cells.length; i++) {
        var c = cells[i];
        if (contains(c, r.x0 + rw(r) / 2, cy)) {
          var a = area(c);
          if (a < bestA) { bestA = a; cell = c; }
        }
      }
      if (cell) {
        var row = free.filter(function (w) {
          return cell.y0 - 1 <= w.cy && w.cy <= cell.y1 + 1 && w.x1 <= cell.x0 + 1 && cell.x0 - w.x1 <= 450;
        }).sort(function (a, b) { return Math.round(a.oy / 3) - Math.round(b.oy / 3) || a.x0 - b.x0; });
        if (row.length) ctx.row = textOf(row).slice(0, 110);
      }
      if (cell || z.kind !== "text") {
        var span = cell && rw(cell) < 3 * Math.max(rw(r), 12) ? cell : r;
        var cx = (span.x0 + span.x1) / 2;
        var top = r.y0;
        function xHit(w) { return w.x0 - 2 <= cx && cx <= w.x1 + 2 || span.x0 - 1 <= w.cx && w.cx <= span.x1 + 1; }
        function isAbove(w) { return w.oy <= top + 2 || w.y1 <= top + 2; }
        var near = free.filter(function (w) { return isAbove(w) && top - w.y1 <= 100 && xHit(w); });
        var far = free.filter(function (w) { return isAbove(w) && top - w.y1 > 100 && top - w.y1 <= 420 && xHit(w) && w.text.length <= 12; });
        var colWords = near.length ? near : far;
        if (colWords.length) {
          var nearest = colWords.reduce(function (best, w) {
            var score = Math.max(0, top - w.y1) + (w.text.length <= 12 ? 0 : 25);
            var bscore = Math.max(0, top - best.y1) + (best.text.length <= 12 ? 0 : 25);
            if (score < bscore - 0.01) return w;
            if (Math.abs(score - bscore) <= 0.01 && w.y1 > best.y1) return w;
            return best;
          });
          var hcell = null, hbest = Infinity;
          for (var hi = 0; hi < cells.length; hi++) {
            var hc = cells[hi];
            if (contains(hc, nearest.cx, (nearest.y0 + nearest.y1) / 2)) {
              var ha = area(hc);
              if (ha < hbest) { hbest = ha; hcell = hc; }
            }
          }
          var text;
          if (hcell && rw(hcell) < 4 * Math.max(rw(span), 20) && rh(hcell) < 40) {
            text = textOf(free.filter(function (w) { return inside(w, hcell); }).sort(function (a, b) { return Math.round(a.oy) - Math.round(b.oy) || a.x0 - b.x0; }));
          } else {
            var sameLine = free.filter(function (w) { return Math.abs(w.oy - nearest.oy) <= 2.5; });
            var leftTxt = phrase(sameLine, nearest, -1, 40, []);
            var rightTxt = phrase(sameLine, nearest, 1, 40, []);
            var prefix = leftTxt.slice(-nearest.text.length) === nearest.text ? leftTxt.slice(0, -nearest.text.length).replace(/\s+$/, "") : leftTxt;
            text = [prefix, rightTxt].filter(Boolean).join(" ").trim();
          }
          text = text.replace(/\s+/g, " ").slice(0, 80);
          if (text) ctx.col = text;
        }
      }
      z.ctx = ctx;
    });
    propagateCol(zones);
  }

  function propagateCol(zones) {
    var checks = zones.filter(function (z) { return (z.kind === "check" || z.kind === "any") && z.page; });
    checks.sort(function (a, b) {
      return a.page - b.page || ((a.rect.x0 + a.rect.x1) / 2) - ((b.rect.x0 + b.rect.x1) / 2) || a.rect.y0 - b.rect.y0;
    });
    var i = 0;
    while (i < checks.length) {
      var j = i + 1;
      var cx = (checks[i].rect.x0 + checks[i].rect.x1) / 2;
      while (j < checks.length && checks[j].page === checks[i].page &&
          Math.abs((checks[j].rect.x0 + checks[j].rect.x1) / 2 - cx) <= 4) j++;
      var col = null;
      for (var k = i; k < j; k++) if (checks[k].ctx && checks[k].ctx.col) { col = checks[k].ctx.col; break; }
      if (col) for (k = i; k < j; k++) if (!checks[k].ctx.col) checks[k].ctx.col = col;
      i = j;
    }
  }

  function detectPage(model, pno) {
    var lines = model.lines;
    var words = wordsOf(lines);
    var textWords = words.filter(function (w) { return !w.is_box; });
    var hs = model.hs, vs = model.vs, rects = model.rects, smalls = model.smalls, diagonals = model.diagonals;
    var pageRect = rect(0, 0, model.width, model.height);
    var cells = gridCells(hs, vs, model.width, model.height);
    var med = median(textWords.map(function (w) { return w.size; }));
    var cands = [];
    function ticked(r) {
      var grown = expand(r, -3, -4, 3, 4);
      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        if (!w.is_box && w.text.length === 1 && CHECK_GLYPHS.indexOf(w.text) >= 0 && inside(w, grown)) return true;
      }
      var n = 0;
      for (i = 0; i < diagonals.length; i++) {
        var d = diagonals[i];
        if (contains(r, (d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2)) n++;
      }
      return n >= 2;
    }
    words.forEach(function (w) {
      if (!w.is_box) return;
      var r = boxFromGlyph(w);
      cands.push(zone("glyph", "check", r, {checked: "☑☒".indexOf(w.text) >= 0 || ticked(r)}));
    });
    smalls.forEach(function (s) {
      cands.push(zone(s[0], "check", s[1], {checked: ticked(s[1])}));
    });
    var runs = charRuns(lines);
    runs.brackets.forEach(function (b) { cands.push(zone("bracket", "check", b.rect, {checked: b.checked})); });
    runs.fills.forEach(function (f) { cands.push(zone("fill", "text", f.rect)); });

    function wordsIn(r) {
      return textWords.filter(function (w) { return inside(w, r) && !w.filler; });
    }
    function hasImage(r) {
      return model.images.some(function (im) {
        var inter = intersection(r, im);
        return !empty(inter) && area(inter) > 0.3 * area(r);
      });
    }
    var combCells = [];
    cells.forEach(function (c) {
      var inner = rect(c.x0 + 1.5, c.y0 + 1, c.x1 - 1.5, c.y1 - 1);
      var ws = wordsIn(c);
      var boxInside = words.some(function (w) { return w.is_box && inside(w, c); });
      if (boxInside || hasImage(c)) return;
      if (!ws.length) {
        if (rw(c) <= 22 && rh(c) <= 28) combCells.push(c);
        var kind = rw(c) <= 60 && rh(c) <= 30 ? "any" : "text";
        cands.push(zone("cell", kind, inner));
        return;
      }
      ws.sort(function (a, b) { return a.y0 - b.y0 || a.x0 - b.x0; });
      var lastOy = ws[ws.length - 1].oy;
      var lastLine = ws.filter(function (w) { return Math.abs(w.oy - lastOy) <= 2.5; });
      var top = Math.min.apply(null, ws.map(function (w) { return w.y0; }));
      var bottom = Math.max.apply(null, ws.map(function (w) { return w.y1; }));
      var lx1 = Math.max.apply(null, lastLine.map(function (w) { return w.x1; }));
      var smallOrBold = ws.every(function (w) { return w.bold; }) || Math.max.apply(null, ws.map(function (w) { return w.size; })) > 1.25 * med;
      var label = textOf(lastLine.slice().sort(function (a, b) { return a.x0 - b.x0; }));
      if (label.charAt(label.length - 1) === ":" && c.x1 - lx1 >= 30 && !smallOrBold) {
        var oys = {};
        ws.forEach(function (w) { oys[Math.round(w.oy)] = 1; });
        var sameTop = Math.min.apply(null, lastLine.map(function (w) { return w.y0; }));
        var y0 = Object.keys(oys).length === 1 ? c.y0 + 1 : sameTop - 1;
        cands.push(zone("label_space", "text", rect(lx1 + 3, y0, c.x1 - 1.5, c.y1 - 1), {colon_residue: true, parent_cell: c}));
      } else if (top - c.y0 < 7 && c.y1 - bottom >= 12 && rh(c) >= 22) {
        cands.push(zone("label_space", "text", rect(c.x0 + 1.5, bottom + 1, c.x1 - 1.5, c.y1 - 1)));
      }
    });
    cands = dropColonResidues(cands, cells, wordsIn);

    var combSrc = combCells.concat(smalls.filter(function (s) { return s[0] === "square"; }).map(function (s) { return s[1]; }));
    combSrc.sort(function (a, b) { return Math.round(a.y0) - Math.round(b.y0) || a.x0 - b.x0; });
    var groups = [];
    combSrc.forEach(function (r) {
      var g = groups.length ? groups[groups.length - 1] : null;
      var prev = g ? g[g.length - 1] : null;
      if (prev && Math.abs(prev.y0 - r.y0) <= 1.2 && Math.abs(prev.y1 - r.y1) <= 1.2 && r.x0 - prev.x1 >= 0 && r.x0 - prev.x1 <= 1.5) g.push(r);
      else groups.push([r]);
    });
    groups = groups.filter(function (g) { return g.length >= 2; });
    var merged = [];
    groups.forEach(function (g) {
      var p = merged.length ? merged[merged.length - 1] : null;
      if (p && Math.abs(p[p.length - 1].y0 - g[0].y0) <= 1.2 && g[0].x0 - p[p.length - 1].x1 > 0 && g[0].x0 - p[p.length - 1].x1 <= 16) {
        var gapR = rect(p[p.length - 1].x1, g[0].y0, g[0].x0, g[0].y1);
        var ok = textWords.filter(function (w) { return inside(w, gapR); }).every(function (w) { return "/-.".indexOf(w.text) >= 0; });
        if (ok) { p.push.apply(p, g); return; }
      }
      merged.push(g.slice());
    });
    merged.forEach(function (g) {
      var heads = 0;
      g.forEach(function (r) {
        if (textWords.some(function (w) { return r.x0 <= w.cx && w.cx <= r.x1 && r.y0 - 25 <= w.y1 && w.y1 <= r.y0 + 1; })) heads++;
      });
      if (heads > g.length / 2) return;
      var box = rect(g[0].x0, Math.min.apply(null, g.map(function (r) { return r.y0; })), g[g.length - 1].x1, Math.max.apply(null, g.map(function (r) { return r.y1; })));
      cands.push(zone("comb", "text", box, {cells: g.map(rlist)}));
    });

    var pageArea = model.width * model.height;
    rects.forEach(function (d) {
      var r = d.rect;
      if (d.stroked || !d.fill) return;
      var lum = luminance(d.fill);
      if (lum < 0.55 || lum > 0.975 || rh(r) < 8 || rh(r) > 60 || rw(r) < 25) return;
      if (area(r) > 0.25 * pageArea || wordsIn(r).length || hasImage(r)) return;
      cands.push(zone("shaded", "text", rect(r.x0 + 1.5, r.y0 + 1, r.x1 - 1.5, r.y1 - 1)));
    });

    function verticalNear(x, y) {
      return vs.some(function (v) { return Math.abs(v[0] - x) <= 4 && v[1] - 4 <= y && y <= v[2] + 4; });
    }
    hs.forEach(function (seg) {
      var x0 = seg[0], x1 = seg[1], y = seg[2], length = x1 - x0;
      if (length < 25 || length > 0.85 * model.width) return;
      if (verticalNear(x0, y) || verticalNear(x1, y)) return;
      var above = textWords.filter(function (w) { return w.y1 <= y - 1 && w.x1 > x0 && w.x0 < x1 && y - w.y1 < 30; });
      var y0 = y - 14;
      above.forEach(function (w) {
        if (!(y - 13 <= w.y1 && w.y1 <= y + 1) && w.y1 + 0.5 > y0) y0 = w.y1 + 0.5;
      });
      var zrect = rect(x0 + 1, y0, x1 - 1, y - 0.6);
      var insideWords = textWords.filter(function (w) { return inside(w, zrect) && !w.filler; });
      if (insideWords.length) {
        var span = Math.max.apply(null, insideWords.map(function (w) { return w.x1; })) - Math.min.apply(null, insideWords.map(function (w) { return w.x0; }));
        if (span >= 0.85 * length || length > 0.6 * model.width) return;
      }
      cands.push(zone("underline", "text", zrect));
    });

    // pdf.js glues every run on the same baseline into one line. Python's rawdict
    // lines stay separate, so "Label:" and the words 80pt to its right are two lines
    // and the first one ends with the colon. Split a baseline where a gap is wider
    // than a space before applying that rule.
    function textRuns(chars) {
      var sorted = chars.slice().sort(function (a, b) { return a.x0 - b.x0; });
      var runs = [], run = [];
      for (var i = 0; i < sorted.length; i++) {
        var ch = sorted[i];
        var prev = run.length ? run[run.length - 1] : null;
        var wide = Math.max(8, 1.5 * (ch.size || 10));
        // pdf.js turns the gap between two text objects into one very wide space.
        if ((ch.c === " " || ch.c === "\u00a0") && ch.x1 - ch.x0 > wide) {
          if (run.length) runs.push(run);
          run = [];
          continue;
        }
        if (prev && ch.x0 - prev.x1 > wide) {
          runs.push(run);
          run = [ch];
        } else run.push(ch);
      }
      if (run.length) runs.push(run);
      return runs;
    }
    lines.forEach(function (chars) {
      textRuns(chars).forEach(function (run) {
        var lw = wordsOf([run]);
        if (!lw.length || lw[lw.length - 1].is_box) return;
        var last = lw[lw.length - 1];
        if (last.text.charAt(last.text.length - 1) !== ":" || last.bold || last.size > 1.15 * med || textOf(lw).length > 80) return;
        var nxt = textWords.filter(function (w) { return Math.abs(w.oy - last.oy) <= 2.5 && w.x0 > last.x1 + 1; }).map(function (w) { return w.x0; });
        var x1 = nxt.length ? Math.min.apply(null, nxt) - 4 : pageRect.x1 - 36;
        if (x1 - last.x1 >= 60) cands.push(zone("blank", "text", rect(last.x1 + 4, last.y0 - 1, x1, last.y1 + 1)));
      });
    });

    var zones = mergeContinuations(dedupe(cands), textWords);
    zones.forEach(function (z) {
      if (z.kind !== "check") {
        var pre = textWords.filter(function (w) { return inside(w, z.rect) && !w.filler; });
        if (z.cells) pre = pre.filter(function (w) { return /[0-9A-Za-z]/.test(w.text); });
        pre.sort(function (a, b) { return Math.round(a.oy) - Math.round(b.oy) || a.x0 - b.x0; });
        z.prefilled = textOf(pre) || null;
      }
      z.page = pno;
    });
    addContext(zones, textWords, cells);
    model.words = words;
    return zones;
  }

  function acroformZones(annots, lines, H, pno) {
    var words = wordsOf(lines).filter(function (w) { return !w.is_box; });
    var zones = [];
    (annots || []).forEach(function (a) {
      if (a.subtype !== "Widget") return;
      var ft = a.fieldType;
      if (ft === "Sig") return;
      var push = a.pushButton || a.fieldType === "Btn" && !a.checkBox && !a.radioButton;
      if (push) return;
      var box = a.rect || [0, 0, 0, 0];
      var r = rect(box[0], H - box[3], box[2], H - box[1]);
      var isCheck = !!(a.checkBox || a.radioButton);
      var z = zone("widget", isCheck ? "check" : "text", r, {field_name: a.fieldName || ""});
      var xref = parseInt(a.id, 10);
      if (xref) z.xref = xref;
      if (a.radioButton && a.exportValue) z.export_value = a.exportValue;
      if (isCheck) z.checked = !!(a.fieldValue && a.fieldValue !== "Off");
      else {
        z.prefilled = (a.fieldValue || "").trim() || null;
        if (ft === "Ch" && a.options) z.choices = a.options.map(function (c) { return typeof c === "string" ? c : c.displayValue || c.exportValue || ""; });
      }
      z.page = pno;
      if (a.alternativeText) z.tooltip = a.alternativeText;
      zones.push(z);
    });
    addContext(zones, words, []);
    zones.forEach(function (z) {
      if (z.tooltip) { z.ctx.tooltip = z.tooltip; delete z.tooltip; }
      z.ctx.field_name = z.field_name;
      delete z.field_name;
    });
    return zones;
  }

  function finalize(zones) {
    zones.forEach(function (z) {
      z.rect = rlist(z.rect);
      if (z.extra) z.extra = z.extra.map(function (r) { return rlist(r); });
    });
    return zones;
  }

  async function detectPdf(bytes, pdfjsLib) {
    var doc = await pdfjsLib.getDocument({data: bytes.slice(0), disableFontFace: true, verbosity: 0}).promise;
    var zones = [], notes = [];
    for (var pno = 1; pno <= doc.numPages; pno++) {
      var page = await doc.getPage(pno);
      var view = page.getViewport({scale: 1});
      var H = view.height, W = view.width;
      if (page.rotate) notes.push("page " + pno + " : rotation " + page.rotate + "°, positions à vérifier");
      var text = await page.getTextContent();
      var ops = await page.getOperatorList();
      var annots = await page.getAnnotations({intent: "display"});
      var lines = readText(text, H);
      var vectors = readVectors(ops.fnArray, ops.argsArray, pdfjsLib.OPS, H);
      var plain = text.items.map(function (it) { return it.str || ""; }).join("").trim();
      var model = {
        width: W, height: H, lines: lines,
        hs: vectors.hs, vs: vectors.vs, rects: vectors.rects, smalls: vectors.smalls,
        diagonals: vectors.diagonals, images: vectors.images
      };
      var widgets = acroformZones(annots, lines, H, pno);
      var flat = detectPage(model, pno);
      if (widgets.length) {
        flat = flat.filter(function (z) {
          return !widgets.some(function (w) {
            var inter = intersection(z.rect, w.rect);
            return !empty(inter) && area(inter) > 0.3 * area(z.rect);
          });
        });
      }
      if (!plain && vectors.images.length) notes.push("page " + pno + " : page scannée (image sans texte), aucune zone détectable");
      var pageZones = widgets.concat(flat);
      pageZones.sort(function (a, b) { return Math.round(a.rect.y0 / 3) - Math.round(b.rect.y0 / 3) || a.rect.x0 - b.rect.x0; });
      zones = zones.concat(pageZones);
    }
    var pageCount = doc.numPages;
    await doc.destroy();
    finalize(zones);
    var kind = zones.some(function (z) { return z.shape === "widget"; }) ? "pdf_acroform" : "pdf_flat";
    return {kind: kind, pages: pageCount, zones: zones, notes: notes, detector: DETECTOR_VERSION};
  }

  function zoneLine(z) {
    var bits = [z.id, z.page ? "p" + z.page : "", KIND_FR[z.kind]];
    var ctx = z.ctx || {};
    CTX_ORDER.forEach(function (k) { if (ctx[k]) bits.push(k + ': "' + ctx[k] + '"'); });
    if (z.cells) bits.push("peigne " + z.cells.length + " cases");
    if (z.extra) bits.push((z.extra.length + 1) + " lignes");
    if (z.max_length) bits.push("max " + z.max_length + " car.");
    if (z.choices) bits.push("valeurs possibles: " + z.choices.slice(0, 12).join(" / "));
    if (z.checked) bits.push("DÉJÀ COCHÉE");
    if (z.prefilled) bits.push('DÉJÀ REMPLIE: "' + String(z.prefilled).slice(0, 60) + '"');
    return bits.filter(Boolean).join(" | ");
  }

  function zonesTxt(zmap) {
    var counts = {check: 0, text: 0, any: 0};
    zmap.zones.forEach(function (z) { counts[z.kind] = (counts[z.kind] || 0) + 1; });
    var head = [
      "ZONE_MAP " + zmap.map_id,
      "Formulaire : " + zmap.source + " (" + (zmap.pages || "?") + " pages)",
      zmap.zones.length + " zones : " + (counts.check || 0) + " cases, " + (counts.text || 0) + " textes, " + (counts.any || 0) + " cellules case-ou-texte",
      "Format : id | page | type | texte autour (row = début de la ligne du tableau, col = en-tête de colonne,",
      "left / right / above = texte à gauche / à droite / au-dessus)."
    ];
    (zmap.notes || []).forEach(function (n) { head.push("Note : " + n); });
    return head.concat([""]).concat(zmap.zones.map(zoneLine)).join("\n") + "\n";
  }

  async function mapId(bytes) {
    var data = new Uint8Array(bytes.byteLength + DETECTOR_VERSION.length);
    data.set(bytes, 0);
    for (var i = 0; i < DETECTOR_VERSION.length; i++) data[bytes.byteLength + i] = DETECTOR_VERSION.charCodeAt(i);
    var subtle = (typeof crypto !== "undefined" && crypto.subtle) ? crypto.subtle : null;
    if (!subtle && typeof require === "function") {
      var nodeCrypto = require("crypto");
      return nodeCrypto.createHash("sha256").update(Buffer.from(data)).digest("hex").slice(0, 8);
    }
    var digest = await subtle.digest("SHA-256", data);
    var hex = [];
    new Uint8Array(digest).forEach(function (b) { hex.push((b < 16 ? "0" : "") + b.toString(16)); });
    return hex.join("").slice(0, 8);
  }

  function tagSpots(z, w, fs) {
    var r = z.rect;
    var mid = (r.y0 + r.y1) / 2 + fs * 0.35;
    var left = [r.x0 - w - 1.5, mid], right = [r.x1 + 1.5, mid];
    var above = [r.x0, r.y0 - 1], below = [r.x0, r.y1 + fs * 0.8 + 0.5];
    if (z.kind === "check") return [left, right, above, below];
    var insideY = rh(r) >= fs + 1 ? r.y0 + fs * 0.9 + 0.5 : r.y1 - 1;
    return [[r.x0 + 1, insideY], [r.x1 - w - 1, insideY], above, left, right, below];
  }

  async function zonesPdf(bytes, zmap, pdfjsLib, PDFLib) {
    var doc = await pdfjsLib.getDocument({data: bytes.slice(0), disableFontFace: true, verbosity: 0}).promise;
    var obstacles = {};
    for (var pno = 1; pno <= doc.numPages; pno++) {
      var page = await doc.getPage(pno);
      var view = page.getViewport({scale: 1});
      var text = await page.getTextContent();
      var lines = readText(text, view.height);
      var words = wordsOf(lines).filter(function (w) { return !w.is_box; });
      obstacles[pno] = words.map(function (w) { return rect(w.x0, w.y0, w.x1, w.y1); });
      zmap.zones.forEach(function (z) {
        if (z.page === pno && z.kind === "check") {
          var r = z.rect;
          obstacles[pno].push(rect(r[0], r[1], r[2], r[3]));
        }
      });
    }
    await doc.destroy();
    var out = await PDFLib.PDFDocument.load(bytes);
    var font = await out.embedFont(PDFLib.StandardFonts.HelveticaBold);
    var pages = out.getPages();
    function drawDown(page, r, H, opts) {
      page.drawRectangle(Object.assign({
        x: r.x0, y: H - r.y1, width: Math.max(rw(r), 0.2), height: Math.max(rh(r), 0.2)
      }, opts));
    }
    zmap.zones.forEach(function (z) {
      if (!z.page) return;
      var page = pages[z.page - 1];
      var H = page.getHeight();
      var color = PDFLib.rgb.apply(null, COLORS[z.kind] || COLORS.text);
      var rects = [z.rect].concat(z.extra || []);
      rects.forEach(function (raw) {
        drawDown(page, rect(raw[0], raw[1], raw[2], raw[3]), H, {borderColor: color, borderWidth: 0.7});
      });
      (z.cells || []).forEach(function (raw) {
        drawDown(page, rect(raw[0], raw[1], raw[2], raw[3]), H, {
          borderColor: color, borderWidth: 0.4, borderDashArray: [1, 1], borderDashPhase: 0
        });
      });
    });
    zmap.zones.forEach(function (z) {
      if (!z.page) return;
      var page = pages[z.page - 1];
      var H = page.getHeight();
      var r = rect(z.rect[0], z.rect[1], z.rect[2], z.rect[3]);
      var fs = rh(r) < 12 || z.kind === "check" ? 5.5 : 6.5;
      var w = font.widthOfTextAtSize(z.id, fs);
      var spots = tagSpots({rect: r, kind: z.kind}, w, fs);
      var chosen = null;
      for (var s = 0; s < spots.length; s++) {
        var x = spots[s][0], y = spots[s][1];
        var bg = rect(x - 0.6, y - fs * 0.8, x + w + 0.6, y + fs * 0.22);
        if (bg.x0 < 0 || bg.x1 > page.getWidth() || bg.y0 < 0) continue;
        var hit = (obstacles[z.page] || []).some(function (o) {
          var inter = intersection(bg, o);
          return !empty(inter);
        });
        if (!hit) { chosen = {x: x, y: y, bg: bg}; break; }
      }
      if (!chosen) {
        var x0 = spots[0][0], y0 = spots[0][1];
        chosen = {x: x0, y: y0, bg: rect(x0 - 0.6, y0 - fs * 0.8, x0 + w + 0.6, y0 + fs * 0.22)};
      }
      obstacles[z.page].push(chosen.bg);
      drawDown(page, chosen.bg, H, {color: PDFLib.rgb(1, 1, 1), opacity: 0.9, borderWidth: 0});
      page.drawText(z.id, {
        x: chosen.x, y: H - chosen.y, size: fs, font: font,
        color: PDFLib.rgb(TAG_COLOR[0], TAG_COLOR[1], TAG_COLOR[2])
      });
    });
    return out.save();
  }

  async function prepare(bytes, filename, pdfjsLib, PDFLib) {
    var zmap = await detectPdf(bytes, pdfjsLib);
    for (var i = 0; i < zmap.zones.length; i++) zmap.zones[i].id = "Z" + (i + 1);
    zmap.map_id = await mapId(bytes);
    zmap.source = filename || "form.pdf";
    zmap.detector = DETECTOR_VERSION;
    var txt = zonesTxt(zmap);
    var pdf = PDFLib ? await zonesPdf(bytes, zmap, pdfjsLib, PDFLib) : null;
    return {zmap: zmap, txt: txt, pdf: pdf};
  }

  return {
    DETECTOR_VERSION: DETECTOR_VERSION,
    prepare: prepare,
    detectPdf: detectPdf,
    zonesTxt: zonesTxt,
    zonesPdf: zonesPdf
  };

}


function runModuleFactory() {
  "use strict";
var ROLE_FR = {value: "la valeur", choice: "la case", option: "l'option", remark: "la remarque", inline: "le texte dans la question"};
  var FIT_MIN = 55;
  var MAX_FS = 9.5, REMARK_FS = 8.0, MIN_FS = 5.0, LINE_GAP = 1.15;
  var LINE_SHAPES = {fill: 1, underline: 1, blank: 1};
  var RANGE_RE = /\d\s*(?:to|-|–|à|bis)\s*\d+\.\d/i;
  var MARKDOWN_RE = /\*\*|__|\[[^\]]*\]\([^)]*\)|^#+\s/m;
  var REDIRECT_RE = /google\.[a-z.]+\/search|\/url\?q=/i;
  var PLACEHOLDER_RE = /\[(?:draft|todo|tbd|à compléter|to be filled)[^\]]*\]/i;
  var ZONE_RE = /^Z[0-9]+$/;
  var MAP_RE = /^[0-9a-f]{8}$/;
  var STYLE = {
    ok: {title: "OK", popup: [0.08, 0.28, 0.58], fill: [0.88, 0.93, 1.0], border: 1.0},
    check: {title: "À vérifier", popup: [0.55, 0.32, 0.04], fill: [1.0, 0.95, 0.82], border: 1.2},
    error: {title: "À traiter", popup: [0.58, 0.10, 0.08], fill: [1.0, 0.90, 0.90], border: 1.4},
    accepted: {title: "Accepté", popup: [0.05, 0.35, 0.22], fill: [0.86, 0.95, 0.90], border: 1.2},
    edited: {title: "Modifié", popup: [0.12, 0.30, 0.48], fill: [0.88, 0.94, 0.98], border: 1.2},
    manual: {title: "Manuel", popup: [0.40, 0.28, 0.06], fill: [1.0, 0.96, 0.86], border: 1.2},
    hand: {title: "À la main", popup: [0.36, 0.18, 0.55], fill: [0.95, 0.91, 1.0], border: 1.2},
    refused: {title: "Refusé", popup: [0.58, 0.10, 0.08], fill: [1.0, 0.90, 0.90], border: 1.4}
  };

  function pyRepr(s) {
    return "'" + String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
  }

  function norm(s) {
    s = String(s == null ? "" : s).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    return s.replace(/[^a-z0-9]+/g, " ").trim();
  }

  function indel(a, b) {
    var n = a.length, m = b.length, prev = new Array(m + 1), i, j;
    for (j = 0; j <= m; j++) prev[j] = j;
    for (i = 1; i <= n; i++) {
      var cur = new Array(m + 1);
      cur[0] = i;
      var ai = a.charCodeAt(i - 1);
      for (j = 1; j <= m; j++) {
        var sub = prev[j - 1] + (ai === b.charCodeAt(j - 1) ? 0 : 2);
        var del = prev[j] + 1, ins = cur[j - 1] + 1;
        cur[j] = sub < del ? (sub < ins ? sub : ins) : (del < ins ? del : ins);
      }
      prev = cur;
    }
    return prev[m];
  }

  function ratio(a, b) {
    if (!a && !b) return 100;
    if (!a || !b) return 0;
    return 100 - 100 * indel(a, b) / (a.length + b.length);
  }

  function partialRatio(s1, s2) {
    if (s1.length > s2.length) { var swap = s1; s1 = s2; s2 = swap; }
    if (!s1.length) return 0;
    var set = {}, i;
    for (i = 0; i < s1.length; i++) set[s1.charAt(i)] = 1;
    var best = 0, n = s1.length, m = s2.length;
    function take(sub) {
      var sc = ratio(s1, sub);
      if (sc > best) best = sc;
      return best >= 99.999;
    }
    for (i = 1; i < n && i <= m; i++) {
      if (!set[s2.charAt(i - 1)]) continue;
      if (take(s2.slice(0, i))) return 100;
    }
    for (i = 0; i <= m - n; i++) {
      if (!set[s2.charAt(i + n - 1)]) continue;
      if (take(s2.slice(i, i + n))) return 100;
    }
    for (i = Math.max(0, m - n); i < m; i++) {
      if (!set[s2.charAt(i)]) continue;
      if (take(s2.slice(i))) return 100;
    }
    return best;
  }

  function tokenSetRatio(s1, s2) {
    function tokens(s) {
      var out = {}, parts = s.split(/\s+/), i;
      for (i = 0; i < parts.length; i++) if (parts[i]) out[parts[i]] = 1;
      return out;
    }
    function keys(obj) { var k, out = []; for (k in obj) if (obj[k]) out.push(k); return out; }
    var A = tokens(s1), B = tokens(s2);
    var ka = keys(A), kb = keys(B);
    if (!ka.length || !kb.length) return 0;
    var inter = [], dab = [], dba = [], i;
    for (i = 0; i < ka.length; i++) (B[ka[i]] ? inter : dab).push(ka[i]);
    for (i = 0; i < kb.length; i++) if (!A[kb[i]]) dba.push(kb[i]);
    if (inter.length && (!dab.length || !dba.length)) return 100;
    dab.sort(); dba.sort();
    var dabS = dab.join(" "), dbaS = dba.join(" ");
    var sectLen = inter.length ? inter.join(" ").length : 0;
    var abLen = dabS.length, baLen = dbaS.length;
    var sectAb = sectLen + (sectLen ? 1 : 0) + abLen;
    var sectBa = sectLen + (sectLen ? 1 : 0) + baLen;
    var lensum = sectAb + sectBa;
    var result = lensum ? 100 - 100 * indel(dabS, dbaS) / lensum : 100;
    if (!sectLen) return result;
    var abRatio = 100 - 100 * ((sectLen ? 1 : 0) + abLen) / (sectLen + sectAb);
    var baRatio = 100 - 100 * ((sectLen ? 1 : 0) + baLen) / (sectLen + sectBa);
    return Math.max(result, abRatio, baRatio);
  }

  function similarity(a, b) {
    a = norm(a); b = norm(b);
    if (!a || !b) return 0;
    return Math.max(tokenSetRatio(a, b), a.length >= 4 ? partialRatio(a, b) : 0);
  }

  function pushErr(errors, path, message) { errors.push({path: path, message: message}); }

  function pyLiteral(v) {
    if (v === null || v === undefined) return "None";
    if (v === true) return "True";
    if (v === false) return "False";
    if (typeof v === "string") return pyRepr(v);
    if (typeof v === "number") return String(v);
    if (Array.isArray(v)) return "[" + v.map(pyLiteral).join(", ") + "]";
    return String(v);
  }

  function typeMsg(v, types) {
    return pyLiteral(v) + " is not of type " + types.map(function (t) { return "'" + t + "'"; }).join(", ");
  }

  function schemaErrors(data) {
    var errors = [];
    function requireProps(obj, keys, path) {
      keys.forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(obj, k)) pushErr(errors, path, "'" + k + "' is a required property");
      });
    }
    function extraProps(obj, allowed, path) {
      var extra = Object.keys(obj).filter(function (k) { return !allowed[k]; });
      if (!extra.length) return;
      var quoted = extra.map(function (k) { return "'" + k + "'"; }).join(", ");
      pushErr(errors, path, "Additional properties are not allowed (" + quoted + " " +
        (extra.length === 1 ? "was" : "were") + " unexpected)");
    }
    function stringOrNull(v, path) {
      if (v !== null && typeof v !== "string") pushErr(errors, path, typeMsg(v, ["string", "null"]));
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      pushErr(errors, [], typeMsg(data, ["object"]));
      return errors;
    }
    requireProps(data, ["form", "answers"], []);
    extraProps(data, {form: 1, answers: 1}, []);
    var form = data.form;
    if (Object.prototype.hasOwnProperty.call(data, "form")) {
      if (!form || typeof form !== "object" || Array.isArray(form)) {
        pushErr(errors, ["form"], typeMsg(form, ["object"]));
      } else {
        requireProps(form, ["zone_map"], ["form"]);
        extraProps(form, {title:1, id:1, revision:1, file_name:1, zone_map:1, pages:1, issuer:1, respondent:1}, ["form"]);
        if (Object.prototype.hasOwnProperty.call(form, "title") && typeof form.title !== "string") {
          pushErr(errors, ["form", "title"], typeMsg(form.title, ["string"]));
        }
        if (Object.prototype.hasOwnProperty.call(form, "file_name") && typeof form.file_name !== "string") {
          pushErr(errors, ["form", "file_name"], typeMsg(form.file_name, ["string"]));
        }
        ["id", "revision", "issuer", "respondent"].forEach(function (k) {
          if (Object.prototype.hasOwnProperty.call(form, k)) stringOrNull(form[k], ["form", k]);
        });
        if (Object.prototype.hasOwnProperty.call(form, "zone_map")) {
          if (typeof form.zone_map !== "string") pushErr(errors, ["form", "zone_map"], typeMsg(form.zone_map, ["string"]));
          else if (!MAP_RE.test(form.zone_map)) pushErr(errors, ["form", "zone_map"], "'" + form.zone_map + "' does not match '^[0-9a-f]{8}$'");
        }
        if (Object.prototype.hasOwnProperty.call(form, "pages") && form.pages !== null && !(typeof form.pages === "number" && Number.isInteger(form.pages))) {
          pushErr(errors, ["form", "pages"], typeMsg(form.pages, ["integer", "null"]));
        }
      }
    }
    if (!Array.isArray(data.answers)) {
      if (Object.prototype.hasOwnProperty.call(data, "answers")) pushErr(errors, ["answers"], typeMsg(data.answers, ["array"]));
    } else if (!data.answers.length) {
      pushErr(errors, ["answers"], "[] should be non-empty");
    } else data.answers.forEach(function (a, i) {
      var path = ["answers", i];
      if (!a || typeof a !== "object" || Array.isArray(a)) { pushErr(errors, path, typeMsg(a, ["object"])); return; }
      requireProps(a, ["ref", "label", "type"], path);
      var typeKnown = Object.prototype.hasOwnProperty.call(a, "type");
      if (a.do_not_fill !== true) {
        if (!typeKnown || a.type === "choice") requireProps(a, ["choice", "zone"], path);
        if (!typeKnown || a.type === "multi_choice") requireProps(a, ["options_checked", "zones"], path);
        if (!typeKnown || a.type === "text" || a.type === "date") requireProps(a, ["value", "zone"], path);
      }
      extraProps(a, {ref:1, page:1, label:1, context:1, type:1, zone:1, zones:1, value:1, choice:1, options_checked:1, remark:1, remark_zone:1, inline_text:1, inline_zone:1, confidence:1, note_for_reviewer:1, do_not_fill:1}, path);
      if (Object.prototype.hasOwnProperty.call(a, "ref")) {
        if (typeof a.ref !== "string") pushErr(errors, path.concat("ref"), typeMsg(a.ref, ["string"]));
        else if (!a.ref.length) pushErr(errors, path.concat("ref"), "'' should be non-empty");
      }
      if (Object.prototype.hasOwnProperty.call(a, "label")) {
        if (typeof a.label !== "string") pushErr(errors, path.concat("label"), typeMsg(a.label, ["string"]));
        else if (!a.label.length) pushErr(errors, path.concat("label"), "'' should be non-empty");
      }
      if (typeKnown && ["text", "date", "choice", "multi_choice", "signature"].indexOf(a.type) < 0) {
        pushErr(errors, path.concat("type"), pyLiteral(a.type) + " is not one of ['text', 'date', 'choice', 'multi_choice', 'signature']");
      }
      if (Object.prototype.hasOwnProperty.call(a, "page") && a.page !== null) {
        if (!(typeof a.page === "number" && Number.isInteger(a.page))) pushErr(errors, path.concat("page"), typeMsg(a.page, ["integer", "null"]));
        else if (a.page < 1) pushErr(errors, path.concat("page"), a.page + " is less than the minimum of 1");
      }
      ["context", "value", "choice", "remark", "inline_text", "note_for_reviewer"].forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(a, k)) stringOrNull(a[k], path.concat(k));
      });
      ["zone", "remark_zone", "inline_zone"].forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(a, k) || a[k] === null) return;
        if (typeof a[k] !== "string") pushErr(errors, path.concat(k), typeMsg(a[k], ["string", "null"]));
        else if (!ZONE_RE.test(a[k])) pushErr(errors, path.concat(k), pyRepr(a[k]) + " does not match '^Z[0-9]+$'");
      });
      if (Object.prototype.hasOwnProperty.call(a, "zones")) {
        if (!Array.isArray(a.zones)) pushErr(errors, path.concat("zones"), typeMsg(a.zones, ["array"]));
        else a.zones.forEach(function (z, zi) {
          if (typeof z !== "string") pushErr(errors, path.concat("zones", zi), typeMsg(z, ["string"]));
          else if (!ZONE_RE.test(z)) pushErr(errors, path.concat("zones", zi), pyRepr(z) + " does not match '^Z[0-9]+$'");
        });
      }
      if (Object.prototype.hasOwnProperty.call(a, "options_checked")) {
        if (!Array.isArray(a.options_checked)) pushErr(errors, path.concat("options_checked"), typeMsg(a.options_checked, ["array"]));
        else a.options_checked.forEach(function (opt, k) {
          if (typeof opt !== "string") pushErr(errors, path.concat("options_checked", k), typeMsg(opt, ["string"]));
        });
      }
      if (Object.prototype.hasOwnProperty.call(a, "confidence") && ["high", "medium", "low"].indexOf(a.confidence) < 0) {
        pushErr(errors, path.concat("confidence"), pyLiteral(a.confidence) + " is not one of ['high', 'medium', 'low']");
      }
      if (Object.prototype.hasOwnProperty.call(a, "do_not_fill") && typeof a.do_not_fill !== "boolean") {
        pushErr(errors, path.concat("do_not_fill"), typeMsg(a.do_not_fill, ["boolean"]));
      }
    });
    errors.sort(function (a, b) {
      var n = Math.max(a.path.length, b.path.length), i;
      for (i = 0; i < n; i++) {
        var av = a.path[i], bv = b.path[i];
        if (av === undefined) return -1;
        if (bv === undefined) return 1;
        if (av < bv) return -1;
        if (av > bv) return 1;
      }
      return 0;
    });
    return errors.map(function (e) {
      var loc = e.path.map(String).join("/") || "(racine)";
      return loc + ": " + e.message;
    });
  }

  function writesOf(a) {
    var out = [];
    if ((a.type === "text" || a.type === "date") && a.value) out.push(["value", a.zone, "text", a.value]);
    else if (a.type === "choice" && a.choice) out.push(["choice", a.zone, "check", a.choice]);
    else if (a.type === "multi_choice") {
      var zones = a.zones || [];
      (a.options_checked || []).forEach(function (opt, k) {
        out.push(["option", k < zones.length ? zones[k] : null, "check", opt]);
      });
    }
    if (a.remark) out.push(["remark", a.remark_zone, "text", a.remark]);
    if (a.inline_text) out.push(["inline", a.inline_zone, "text", a.inline_text]);
    return out;
  }

  function shortCtx(ctx) {
    return Object.keys(ctx).filter(function (k) { return ctx[k] && k !== "line" && k !== "field_name"; })
      .map(function (k) { return k + ": " + String(ctx[k]).slice(0, 40); }).join(" ; ").slice(0, 160);
  }

  function fitMessage(a, role, payload, zone) {
    var ctx = zone.ctx || {};
    var around = Object.keys(ctx).map(function (k) { return ctx[k]; }).filter(Boolean);
    if (!around.length) return null;
    var blob = norm(around.join(" "));
    var ref = norm(a.ref);
    if (role === "choice" || role === "option") {
      var side = ["col", "above", "right"].map(function (k) { return ctx[k]; }).filter(Boolean);
      if (!side.length) side = around;
      var col = Math.max.apply(null, side.map(function (v) { return similarity(payload, v); }));
      if (col < FIT_MIN) return zone.id + " : « " + payload + " » ne figure pas autour de la case (" + shortCtx(ctx) + ")";
      if (role === "choice") {
        var rowVals = ["row", "left", "line"].map(function (k) { return ctx[k]; }).filter(Boolean);
        if (!rowVals.length) rowVals = around;
        var row = Math.max.apply(null, rowVals.map(function (v) { return similarity(a.label, v); }).concat(
          rowVals.map(function (v) { return similarity(a.context || "", v); })));
        if (row < FIT_MIN && !(ref.length >= 2 && (" " + blob + " ").indexOf(" " + ref + " ") >= 0)) {
          return zone.id + " : la ligne de cette case ne ressemble pas à la question (" + shortCtx(ctx) + ")";
        }
      }
      return null;
    }
    var cands = [a.label, a.context || ""].filter(Boolean);
    var score = 0;
    cands.forEach(function (c) { around.forEach(function (v) { var s = similarity(c, v); if (s > score) score = s; }); });
    if (role === "remark" || role === "inline" || score >= FIT_MIN) return null;
    if (ref.length >= 2 && (" " + blob + " ").indexOf(" " + ref + " ") >= 0) return null;
    return zone.id + " : le texte autour de la zone ne ressemble pas au libellé « " + String(a.label).slice(0, 50) + " » (" + shortCtx(ctx) + ")";
  }

  function validateAnswers(data, zmap) {
    var errors = schemaErrors(data), warnings = [], fit = {};
    if (errors.length) return {errors: errors, warnings: warnings, fit: fit};
    var zones = {};
    (zmap.zones || []).forEach(function (z) { zones[z.id] = z; });
    if (data.form.zone_map !== zmap.map_id) {
      errors.push("form.zone_map vaut " + pyRepr(data.form.zone_map) + " mais la carte des zones actuelle est " +
        pyRepr(zmap.map_id) + " : réponses produites sur un autre zones.txt, refaire avec les fichiers actuels");
    }
    var used = {};
    data.answers.forEach(function (a, i) {
      var where = "answers[" + i + "] (ref " + pyRepr(a.ref) + ", " + pyRepr(String(a.label).slice(0, 40)) + ")";
      if (RANGE_RE.test(a.ref) || String(a.ref).indexOf(",") >= 0) {
        errors.push(where + ": ref regroupe plusieurs questions; une entrée par question est exigée");
      }
      ["value", "remark", "inline_text", "choice"].forEach(function (fld) {
        var s = a[fld];
        if (!s) return;
        if (MARKDOWN_RE.test(s)) errors.push(where + "." + fld + ": contient du markdown (" + pyRepr(String(s).slice(0, 40)) + "); texte brut exigé");
        if (REDIRECT_RE.test(s)) errors.push(where + "." + fld + ": lien de redirection Google (" + pyRepr(String(s).slice(0, 60)) + "); mettre l'URL réelle");
        if (PLACEHOLDER_RE.test(s)) errors.push(where + "." + fld + ": placeholder (" + pyRepr(String(s).slice(0, 40)) + "); mettre null + note_for_reviewer");
      });
      if (a.type === "choice" && a.options_checked && !(Array.isArray(a.options_checked) && a.options_checked.length === 0)) {
        errors.push(where + ": options_checked interdit pour type 'choice'");
      }
      if ((a.type === "text" || a.type === "date") && a.choice) errors.push(where + ": champ 'choice' inattendu pour type " + pyRepr(a.type));
      if (a.type === "multi_choice" && (a.zones || []).length !== (a.options_checked || []).length) {
        errors.push(where + ": 'zones' doit avoir une zone par élément de options_checked, dans le même ordre");
      }
      if ((a.value == null) && (a.type === "text" || a.type === "date") && !a.note_for_reviewer && !a.do_not_fill) {
        warnings.push(where + ": valeur vide sans note_for_reviewer");
      }
      if (a.do_not_fill || a.type === "signature") return;
      writesOf(a).forEach(function (w) {
        var role = w[0], zid = w[1], op = w[2], payload = w[3];
        if (zid == null) {
          warnings.push(where + ": aucune zone pour " + ROLE_FR[role] + " « " + String(payload).slice(0, 40) + " » (à reporter à la main)");
          return;
        }
        var z = zones[zid];
        if (!z) { errors.push(where + ": zone " + zid + " inexistante dans zones.txt"); return; }
        if (op === "check" && z.kind === "text") errors.push(where + ": " + zid + " est une zone de texte, pas une case à cocher");
        else if (op === "text" && z.kind === "check") errors.push(where + ": " + zid + " est une case à cocher, pas une zone de texte (" + ROLE_FR[role] + ")");
        if (Object.prototype.hasOwnProperty.call(used, zid)) {
          errors.push(where + ": zone " + zid + " déjà utilisée par answers[" + used[zid] + "] ; une zone = une réponse");
        }
        used[zid] = i;
        if (op === "text" && z.max_length && Array.from(String(payload)).length > z.max_length) {
          warnings.push(where + ": " + zid + " limitée à " + z.max_length + " caractères (" + Array.from(String(payload)).length + " fournis)");
        }
        if (op === "text" && z.cells) {
          var n = z.cells.length, compact = String(payload).replace(/[\s/.\-]/g, "");
          if (payload.length !== n && compact.length !== n) {
            warnings.push(where + ": " + zid + " a " + n + " cases, la valeur « " + payload + " » n'y tient pas exactement");
          }
        }
        if (op === "text" && z.choices && z.choices.indexOf(payload) < 0) {
          errors.push(where + ": " + zid + " n'accepte que : " + z.choices.slice(0, 12).join(" / "));
        }
        var msg = fitMessage(a, role, payload, z);
        if (msg) { if (!fit[i]) fit[i] = []; fit[i].push(msg); }
      });
      if (a.remark && a.remark.length > 160) warnings.push(where + ": remark longue (" + a.remark.length + " car.), risque de débordement");
    });
    return {errors: errors, warnings: warnings, fit: fit};
  }

  function formatForGem(errors) {
    return ["Le JSON produit ne respecte pas le format attendu. Corrige uniquement ces points et renvoie le JSON complet :"]
      .concat(errors.map(function (e) { return "- " + e; })).join("\n");
  }

  function sameText(prefilled, value) {
    var a = norm(prefilled), b = norm(value);
    return !!(a && b) && (a === b || a.indexOf(b) >= 0);
  }

  function buildPlan(zmap, data, fit) {
    var zones = {};
    zmap.zones.forEach(function (z) { zones[z.id] = z; });
    fit = fit || {};
    var ops = [], answers = [], used = {}, ignored = {}, skipped = [];
    data.answers.forEach(function (a, i) {
      var info = {
        index: i, ref: a.ref, label: a.label, context: a.context == null ? null : a.context, type: a.type,
        confidence: a.confidence || "high", note: a.note_for_reviewer == null ? null : a.note_for_reviewer,
        zones: [], messages: (fit[i] || []).slice()
      };
      answers.push(info);
      if (a.do_not_fill || a.type === "signature") {
        info.status = "skipped";
        var why = a.type === "signature" ? "signature" : "do_not_fill";
        [a.zone].concat(a.zones || []).forEach(function (zid) {
          if (!zid) return;
          // Never written by the filler, but shown in review so the reviewer
          // knows it is left for them (sign by hand, or type a name if needed).
          if (!ignored[zid] && zones[zid]) skipped.push({zone: zid, answer: i, why: why});
          ignored[zid] = 1;
          info.zones.push(zid);
        });
        return;
      }
      var writes = writesOf(a);
      if (!writes.length) {
        info.status = "empty";
        if (a.zone) info.zones.push(a.zone);
        return;
      }
      var flag = info.confidence !== "high" || !!info.note || !!info.messages.length;
      var placed = 0, already = 0, conflict = 0, missing = 0;
      writes.forEach(function (w) {
        var role = w[0], zid = w[1], op = w[2], payload = w[3];
        if (!zid) {
          missing++;
          info.messages.push("aucune zone pour " + ROLE_FR[role] + " « " + String(payload).slice(0, 60) + " » : à reporter à la main");
          return;
        }
        var z = zones[zid];
        info.zones.push(zid);
        used[zid] = 1;
        if (op === "check") {
          if (z.checked) { already++; return; }
          ops.push({op: "check", zone: zid, answer: i, role: role, flag: flag});
        } else {
          var pre = z.prefilled;
          if (pre) {
            if (sameText(pre, payload)) already++;
            else {
              conflict++;
              info.messages.push(zid + " contient déjà « " + String(pre).slice(0, 60) + " » : « " + String(payload).slice(0, 60) + " » non écrit");
            }
            return;
          }
          ops.push({op: "text", zone: zid, answer: i, role: role, text: payload, flag: flag});
        }
        placed++;
      });
      if (conflict) info.status = "conflict";
      else if (missing) info.status = (placed || already) ? "partial" : "no_zone";
      else if (placed) info.status = "placed";
      else info.status = "already_filled";
    });
    // A zone a written answer also uses is not "left for the reviewer".
    skipped = skipped.filter(function (s) { return !used[s.zone]; });
    return {ops: ops, answers: answers, unused: unusedZones(zmap.zones, used, ignored), skipped: skipped,
      map_id: zmap.map_id, detector: zmap.detector};
  }

  function unusedZones(zones, used, ignored) {
    // Include unticked checkboxes so the review overlay/PDF can outline them in
    // yellow like other unanswered zones. Shared-row "any" cells stay skipped:
    // leaving peer choice columns blank is normal.
    var anyRects = zones.filter(function (z) { return z.kind === "any" && z.page; }).map(function (z) {
      return {id: z.id, page: z.page, rect: z.rect};
    });
    var out = [];
    zones.forEach(function (z) {
      if (used[z.id] || ignored[z.id] || z.prefilled) return;
      if (z.kind === "any" && z.page) {
        var y0 = z.rect[1], y1 = z.rect[3];
        var shared = anyRects.some(function (o) {
          return o.id !== z.id && o.page === z.page && o.rect[1] < y1 && o.rect[3] > y0;
        });
        if (shared) return;
      }
      out.push(z.id);
    });
    return out;
  }

  function wrap(font, text, width, fs) {
    var lines = [];
    String(text).split("\n").forEach(function (para) {
      var cur = "";
      para.split(/\s+/).filter(Boolean).forEach(function (word) {
        var cand = (cur ? cur + " " : "") + word;
        if (font.widthOfTextAtSize(cand, fs) <= width) { cur = cand; return; }
        if (cur) lines.push(cur);
        while (font.widthOfTextAtSize(word, fs) > width && word.length > 1) {
          var k = word.length;
          while (k > 1 && font.widthOfTextAtSize(word.slice(0, k), fs) > width) k--;
          lines.push(word.slice(0, k));
          word = word.slice(k);
        }
        cur = word;
      });
      lines.push(cur);
    });
    return lines.filter(function (ln) { return ln; }).length ? lines.filter(function (ln) { return ln; }) : [""];
  }

  function putText(page, x, yDown, text, fs, font, H) {
    page.drawText(text, {x: x, y: H - yDown, size: fs, font: font});
  }

  function drawCheck(page, rect, shape, bold, H) {
    var r = {x0: rect[0], y0: rect[1], x1: rect[2], y1: rect[3]};
    if (shape === "bracket") {
      var trim = Math.min((r.x1 - r.x0) * 0.22, (r.y1 - r.y0) * 0.35);
      r = {x0: r.x0 + trim, y0: r.y0, x1: r.x1 - trim, y1: r.y1};
      var side = Math.min(r.x1 - r.x0, (r.y1 - r.y0) * 0.8);
    } else if (shape === "cell") {
      side = Math.min(r.x1 - r.x0, r.y1 - r.y0, 10) * 0.85;
    } else if (shape === "circle") {
      side = Math.min(r.x1 - r.x0, r.y1 - r.y0) * 0.85;
    } else {
      side = Math.min(r.x1 - r.x0, r.y1 - r.y0);
    }
    var fs = side * 1.15;
    var w = bold.widthOfTextAtSize("X", fs);
    var cap = 0.716 * fs;
    putText(page, (r.x0 + r.x1) / 2 - w / 2, (r.y0 + r.y1) / 2 + cap / 2, "X", fs, bold, H);
  }

  function drawBoxText(page, rect, text, maxFs, font, H) {
    var r = {x0: rect[0], y0: rect[1], x1: rect[2], y1: rect[3]};
    var pad = 1.5, width = (r.x1 - r.x0) - 2 * pad, height = (r.y1 - r.y0) - 1;
    var fs = Math.min(maxFs, Math.max(MIN_FS, height / LINE_GAP));
    var lines, total;
    while (true) {
      lines = wrap(font, text, width, fs);
      total = lines.length * fs * LINE_GAP;
      if (total <= height + 0.5 || fs <= MIN_FS) break;
      fs = Math.round((fs - 0.25) * 100) / 100;
    }
    var y = (r.y1 - r.y0) > 4 * maxFs * LINE_GAP ? r.y0 + 2 : r.y0 + Math.max(0, ((r.y1 - r.y0) - total) / 2);
    lines.forEach(function (ln, k) {
      putText(page, r.x0 + pad, y + fs * 0.88 + k * fs * LINE_GAP, ln, fs, font, H);
    });
    return {fontsize: fs, lines: lines.length, overflow: total > height + 0.5};
  }

  function drawLineText(page, rects, text, maxFs, font, H) {
    var pad = 1.5;
    var fs = Math.min(maxFs, Math.min.apply(null, rects.map(function (r) { return r[3] - r[1]; })) * 0.85);
    var placed, remaining;
    while (true) {
      remaining = String(text).split(/\s+/).filter(Boolean);
      placed = [];
      rects.forEach(function (r) {
        var cur = "";
        while (remaining.length) {
          var cand = (cur ? cur + " " : "") + remaining[0];
          if (font.widthOfTextAtSize(cand, fs) <= (r[2] - r[0]) - 2 * pad) { cur = cand; remaining.shift(); }
          else break;
        }
        placed.push(cur);
      });
      if (!remaining.length || fs <= MIN_FS) break;
      fs = Math.round((fs - 0.25) * 100) / 100;
    }
    var overflow = remaining.length > 0;
    if (overflow) placed[placed.length - 1] = (placed[placed.length - 1] + " " + remaining.join(" ")).trim();
    placed.forEach(function (ln, i) {
      if (ln) putText(page, rects[i][0] + pad, rects[i][3] - 2, ln, fs, font, H);
    });
    return {fontsize: fs, lines: placed.filter(Boolean).length, overflow: overflow};
  }

  function drawComb(page, cells, text, font, H) {
    var chars = String(text).split("");
    if (chars.length !== cells.length) chars = String(text).replace(/[\s/.\-]/g, "").split("");
    var fs = Math.min(11, Math.min.apply(null, cells.map(function (c) { return c[3] - c[1]; })) * 0.7);
    cells.forEach(function (c, i) {
      if (i >= chars.length) return;
      var w = font.widthOfTextAtSize(chars[i], fs);
      putText(page, (c[0] + c[2]) / 2 - w / 2, (c[1] + c[3]) / 2 + 0.36 * fs, chars[i], fs, font, H);
    });
    return {fontsize: fs, lines: 1, overflow: chars.length > cells.length};
  }

  function widgetIndex(doc) {
    var form;
    try { form = doc.getForm(); } catch (err) { return null; }
    var byObj = {};
    var ctx = doc.context;
    form.getFields().forEach(function (field) {
      var widgets = field.acroField && field.acroField.getWidgets ? field.acroField.getWidgets() : [];
      widgets.forEach(function (widget) {
        var ref = ctx.getObjectRef(widget.dict);
        if (ref) byObj[ref.objectNumber] = field;
      });
    });
    return {form: form, byObj: byObj, written: []};
  }

  function writeWidget(index, z, op) {
    var field = z.xref ? index.byObj[z.xref] : null;
    if (!field && z.ctx && z.ctx.field_name) {
      try { field = index.form.getField(z.ctx.field_name); } catch (err) { field = null; }
    }
    if (!field) return false;
    if (op.op === "check") {
      if (typeof field.check === "function") field.check();
      else if (typeof field.select === "function" && z.export_value) field.select(z.export_value);
      else return false;
    } else if (typeof field.setText === "function") {
      field.setText(op.text == null ? "" : String(op.text));
    } else if (typeof field.select === "function") {
      field.select(op.text == null ? "" : String(op.text));
    } else return false;
    index.written.push(field);
    return true;
  }

  async function fillPdf(bytes, ops, zones, PDFLib, fonts) {
    var doc = await PDFLib.PDFDocument.load(bytes);
    var reg, bold;
    if (fonts && fonts.regular) {
      if (fonts.fontkit) doc.registerFontkit(fonts.fontkit);
      reg = await doc.embedFont(fonts.regular);
      bold = await doc.embedFont(fonts.bold || fonts.regular);
    } else {
      reg = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      bold = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    }
    var pages = doc.getPages();
    var results = [];
    var fields = null;
    var widgetWrites = 0;
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i], z = zones[op.zone];
      var page = pages[z.page - 1];
      var H = page.getHeight();
      var maxFs = op.role === "remark" ? REMARK_FS : MAX_FS;
      if (z.shape === "widget") {
        if (!fields) fields = widgetIndex(doc);
        var wrote = false;
        if (fields) {
          try { wrote = writeWidget(fields, z, op); }
          catch (err) { wrote = false; }
        }
        if (wrote) {
          widgetWrites += 1;
          results.push({op: op, ok: true, overflow: false});
          continue;
        }
      }
      if (op.op === "check") {
        drawCheck(page, z.rect, z.shape, bold, H);
        results.push({op: op, ok: true, overflow: false});
        continue;
      }
      var info;
      if (z.cells) info = drawComb(page, z.cells, op.text, reg, H);
      else if (LINE_SHAPES[z.shape]) info = drawLineText(page, [z.rect].concat(z.extra || []), op.text, maxFs, reg, H);
      else info = drawBoxText(page, z.rect, op.text, maxFs, reg, H);
      results.push({op: op, ok: !info.overflow, fontsize: info.fontsize, lines: info.lines, overflow: info.overflow});
    }
    if (widgetWrites && fields) {
      try { fields.form.updateFieldAppearances(reg); }
      catch (err) {
        fields.written.forEach(function (field) {
          try { if (field.updateAppearances) field.updateAppearances(reg); } catch (e) {}
        });
      }
    }
    return {doc: doc, results: results};
  }

  function zoneRect(z) {
    var r = z.rect.slice();
    (z.extra || []).forEach(function (e) {
      r[0] = Math.min(r[0], e[0]); r[1] = Math.min(r[1], e[1]);
      r[2] = Math.max(r[2], e[2]); r[3] = Math.max(r[3], e[3]);
    });
    return r;
  }

  function expand(r, d) {
    return [r[0] - d, r[1] - d, r[2] + d, r[3] + d];
  }

  function popupTitle(kind, lines) {
    var base = STYLE[kind].title, i;
    for (i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line) continue;
      if (line.indexOf("Zone ") === 0) return base + " · " + line.split(/\s+/)[1];
      if (line.charAt(0) === "Z" && line.length > 1 && line.charAt(1) >= "0" && line.charAt(1) <= "9") {
        return base + " · " + line.split(/\s+/)[0].replace(/—$/, "").trim();
      }
    }
    return base;
  }

  function pdfRect(r, H) { return [r[0], H - r[3], r[2], H - r[1]]; }

  function mark(pdfDoc, page, rectDown, lines, kind, PDFLib) {
    var style = STYLE[kind];
    var body = lines.map(function (ln) { return String(ln).trim(); }).filter(Boolean).join("\n");
    var title = popupTitle(kind, lines);
    var H = page.getHeight();
    var W = page.getWidth();
    // add_rect_annot inflates /Rect by the default 1pt border, then set_border
    // changes the stroke without touching /Rect again.
    var annotDown = expand(rectDown, 1);
    var box = pdfRect(annotDown, H);
    var draw = pdfRect(rectDown, H);
    page.drawRectangle({
      x: draw[0], y: draw[1], width: Math.max(draw[2] - draw[0], 0.2), height: Math.max(draw[3] - draw[1], 0.2),
      color: PDFLib.rgb(style.fill[0], style.fill[1], style.fill[2]), opacity: 0.45, borderWidth: 0
    });
    page.drawRectangle({
      x: draw[0], y: draw[1], width: Math.max(draw[2] - draw[0], 0.2), height: Math.max(draw[3] - draw[1], 0.2),
      borderColor: PDFLib.rgb(style.popup[0], style.popup[1], style.popup[2]), borderWidth: style.border
    });
    var ctx = pdfDoc.context;
    var annot = ctx.obj({
      Type: "Annot", Subtype: "Square",
      Rect: box,
      C: style.popup,
      BS: {W: style.border, S: "S"},
      Contents: PDFLib.PDFHexString.fromText(body),
      T: PDFLib.PDFHexString.fromText(title),
      Subj: PDFLib.PDFString.of(kind),
      F: 4
    });
    annot.set(PDFLib.PDFName.of("RD"), ctx.obj([1, 1, 1, 1]));
    var stroke = style.popup.map(function (n) {
      var s = String(Math.round(n * 100) / 100);
      if (s.charAt(0) === "0") s = s.slice(1);
      return s;
    }).join(" ");
    var apBody = style.border + " w\n" + stroke + " RG\n" +
      draw[0] + " " + draw[1] + " " + (draw[2] - draw[0]) + " " + (draw[3] - draw[1]) + " re\nS\n";
    var apRef = ctx.register(ctx.stream(apBody, {
      Type: "XObject", Subtype: "Form", BBox: box, Matrix: [1, 0, 0, 1, 0, 0]
    }));
    annot.set(PDFLib.PDFName.of("AP"), ctx.obj({N: apRef}));
    var annotRef = ctx.register(annot);
    var linesN = body.split("\n").length;
    var popH = Math.max(70, 16 * (linesN + 1));
    var pop = [rectDown[2] + 8, rectDown[1], rectDown[2] + 260, rectDown[1] + popH];
    if (pop[2] > W - 4) pop = [Math.max(4, rectDown[0] - 260), rectDown[1], rectDown[0] - 8, rectDown[1] + popH];
    if (pop[0] < 4) pop = [4, pop[1], Math.min(W - 4, 256), pop[3]];
    var pageH = H;
    if (pop[3] > pageH - 4) { var dy = pageH - 4 - pop[3]; pop[1] += dy; pop[3] += dy; }
    if (pop[1] < 4) { dy = 4 - pop[1]; pop[1] += dy; pop[3] += dy; }
    var popPdf = pdfRect(pop, H);
    var popup = ctx.obj({
      Type: "Annot", Subtype: "Popup",
      Rect: popPdf, Parent: annotRef, Open: false, F: 4, C: style.popup
    });
    var popupRef = ctx.register(popup);
    annot.set(PDFLib.PDFName.of("Popup"), popupRef);
    var name = PDFLib.PDFName.of("Annots");
    var existing = page.node.lookup(name);
    var arr;
    if (existing) arr = page.node.context.lookup(existing);
    if (!arr || typeof arr.push !== "function") {
      arr = ctx.obj([]);
      page.node.set(name, arr);
    }
    arr.push(annotRef);
    arr.push(popupRef);
  }

  function checkPlanZones(plan, zmap) {
    if (plan.map_id && zmap.map_id && plan.map_id !== zmap.map_id) {
      throw new Error("carte de zones incompatible : plan map_id=" + plan.map_id + " mais zones/ map_id=" + zmap.map_id);
    }
    var known = {};
    zmap.zones.forEach(function (z) { known[z.id] = 1; });
    var missing = {};
    (plan.ops || []).forEach(function (o) { if (o.zone && !known[o.zone]) missing[o.zone] = 1; });
    (plan.unused || []).forEach(function (zid) { if (zid && !known[zid]) missing[zid] = 1; });
    var ids = Object.keys(missing).sort();
    if (ids.length) throw new Error("plan.json référence des zones absentes de la carte actuelle : " + ids.slice(0, 12).join(", "));
  }

  function reviewItems(plan, zmap, fillResults) {
    // Overflow still draws text (ok:false + overflow:true). Keep those zones in the
    // review list so remarks and long values stay decidable and colourable.
    var overflow = {};
    (fillResults || []).forEach(function (r) {
      if (r && r.overflow) overflow[r.op.zone] = 1;
    });
    var answers = {};
    (plan.answers || []).forEach(function (a) { answers[a.index] = a; });
    var zones = {};
    (zmap.zones || []).forEach(function (z) { zones[z.id] = z; });
    var items = [];
    (plan.ops || []).forEach(function (op) {
      var z = zones[op.zone];
      if (!z || !z.page) return;
      var ans = answers[op.answer] || {};
      items.push({
        zone: op.zone, page: z.page, rect: zoneRect(z),
        ref: ans.ref || "", label: ans.label || "", role: op.role || "value",
        kind: op.op, text: op.op === "check" ? "" : (op.text || ""),
        flag: !!op.flag || !!overflow[op.zone],
        overflow: !!overflow[op.zone], answer: op.answer
      });
    });
    (plan.unused || []).forEach(function (zid) {
      var z = zones[zid];
      if (!z || !z.page) return;
      items.push({
        zone: zid, page: z.page, rect: zoneRect(z),
        ref: "", label: "", role: "empty",
        kind: "empty", text: "", flag: true, overflow: false, answer: -1
      });
    });
    // Signature / do-not-fill zones: not written, left to the reviewer. Same
    // behaviour as unfilled zones (click to type or tick), own role/colour.
    (plan.skipped || []).forEach(function (s) {
      var z = zones[s.zone];
      if (!z || !z.page) return;
      var ans = answers[s.answer] || {};
      items.push({
        zone: s.zone, page: z.page, rect: zoneRect(z),
        ref: ans.ref || "", label: ans.label || "", role: s.why,
        kind: "empty", text: "", flag: false, overflow: false, answer: s.answer
      });
    });
    return items;
  }

  // Decisions store: legacy string "accepted"|"refused", or
  // {status, op?, text?, source?}. Pending = missing key.
  function normalizeDecision(raw) {
    if (raw == null) return null;
    if (typeof raw === "string") {
      if (raw === "accepted" || raw === "refused" || raw === "edited") return {status: raw};
      return null;
    }
    if (typeof raw !== "object" || Array.isArray(raw)) return null;
    var status = raw.status;
    if (status !== "accepted" && status !== "refused" && status !== "edited") return null;
    var out = {status: status};
    if (raw.op === "text" || raw.op === "check") out.op = raw.op;
    if (typeof raw.text === "string") out.text = raw.text;
    if (raw.source === "review-card" || raw.source === "yellow-zone") out.source = raw.source;
    return out;
  }

  function decisionStatus(decisions, zone) {
    var d = normalizeDecision(decisions && decisions[zone]);
    return d ? d.status : "pending";
  }

  // keepPending: review preview. Ops with no decision yet and refused ops are
  // still written, so the reviewer keeps seeing every proposed answer (a
  // refused zone is only shown in red). Refused answers are left out of the
  // validated PDF, which is built without keepPending.
  function applyDecisionOverrides(planOps, decisions, zones, keepPending) {
    var writeOps = [];
    var used = {};
    (planOps || []).forEach(function (op) {
      var d = normalizeDecision(decisions && decisions[op.zone]);
      if ((!d || d.status === "refused") && keepPending) {
        writeOps.push(op);
        used[op.zone] = 1;
        return;
      }
      if (!d || d.status === "refused") return;
      if (d.status === "accepted") {
        writeOps.push(op);
        used[op.zone] = 1;
        return;
      }
      if (d.status !== "edited") return;
      var next = {
        op: (d.op === "text" || d.op === "check") ? d.op : op.op,
        zone: op.zone,
        answer: op.answer,
        role: op.role || "value",
        flag: !!op.flag
      };
      if (next.op === "text") {
        next.text = typeof d.text === "string" ? d.text : (op.text || "");
      }
      writeOps.push(next);
      used[op.zone] = 1;
    });
    Object.keys(decisions || {}).forEach(function (zid) {
      if (used[zid]) return;
      var d = normalizeDecision(decisions[zid]);
      if (!d || d.status !== "edited") return;
      var z = zones && zones[zid];
      if (!z) return;
      var opKind = (d.op === "text" || d.op === "check")
        ? d.op
        : (z.kind === "check" ? "check" : "text");
      var manual = {op: opKind, zone: zid, answer: -1, role: "manual", flag: true};
      if (opKind === "text") manual.text = typeof d.text === "string" ? d.text : "";
      writeOps.push(manual);
    });
    return writeOps;
  }

  function reviewOn(doc, plan, zmap, fillResults, PDFLib, decisions) {
    checkPlanZones(plan, zmap);
    var zones = {};
    zmap.zones.forEach(function (z) { zones[z.id] = z; });
    var overflow = {};
    var failed = {};
    fillResults.forEach(function (r) {
      var key = r.op.answer + ":" + r.op.zone;
      if (r.overflow) overflow[key] = 1;
      if (r.ok === false) failed[key] = r.error || "écriture impossible";
    });
    var byAnswer = {};
    plan.ops.forEach(function (op) {
      if (!byAnswer[op.answer]) byAnswer[op.answer] = [];
      byAnswer[op.answer].push(op);
    });
    var pages = doc.getPages();
    plan.answers.forEach(function (ans) {
      var head = "[" + ans.ref + "] " + String(ans.label).slice(0, 70);
      (byAnswer[ans.index] || []).forEach(function (op) {
        var z = zones[op.zone];
        if (!z || !z.page) return;
        var over = !!overflow[ans.index + ":" + op.zone];
        var fail = failed[ans.index + ":" + op.zone];
        var toCheck = op.flag || over || fail;
        var status = decisionStatus(decisions, op.zone);
        var d = normalizeDecision(decisions && decisions[op.zone]);
        var lines = [head, "Zone " + op.zone, "Confiance  " + (ans.confidence || "—")];
        var kind;
        if (status === "edited") {
          lines.push("Statut  modifié");
          if (d && d.op) lines.push("Écriture  " + d.op);
          if (over) lines.push("• texte trop long pour la zone");
          kind = "edited";
        } else if (status === "accepted") {
          lines.push("Statut  accepté");
          kind = "accepted";
        } else if (status === "refused") {
          lines.push("Statut  refusé");
          lines.push("Absente du PDF validé.");
          kind = "refused";
        } else if (toCheck) {
          lines.push("Statut  à vérifier");
          if (ans.note) lines.push("Note  " + ans.note);
          (ans.messages || []).forEach(function (m) { if (m) lines.push("• " + m); });
          if (over) lines.push("• texte trop long pour la zone");
          if (fail) lines.push("• " + fail);
          kind = "check";
        } else {
          lines.push("Statut  ajout OK");
          kind = "ok";
        }
        mark(doc, pages[z.page - 1], expand(zoneRect(z), 1.5), lines, kind, PDFLib);
      });
      if (ans.status === "conflict" || ans.status === "empty") {
        ans.zones.forEach(function (zid) {
          var z = zones[zid];
          if (!z || !z.page) return;
          var why = ans.note || (ans.messages || []).join(" ") || ans.status;
          mark(doc, pages[z.page - 1], expand(zoneRect(z), 3), [head, "Zone " + zid, "Statut  " + ans.status, why], "error", PDFLib);
        });
      }
    });
    plan.unused.forEach(function (zid) {
      var z = zones[zid];
      if (!z || !z.page) return;
      var d = normalizeDecision(decisions && decisions[zid]);
      if (d && (d.status === "edited" || d.status === "accepted")) {
        var manualLines = ["Zone " + zid, "Statut  saisie manuelle"];
        if (d.op) manualLines.push("Écriture  " + d.op);
        if (typeof d.text === "string" && d.text) manualLines.push(d.text.slice(0, 80));
        mark(doc, pages[z.page - 1], expand(zoneRect(z), 1.5), manualLines, "manual", PDFLib);
        return;
      }
      var ctx = Object.keys(z.ctx || {}).filter(function (k) { return z.ctx[k] && k !== "line"; })
        .map(function (k) { return k + ": " + z.ctx[k]; }).join(" · ");
      var lines = ["Zone " + zid, "Statut  sans réponse"];
      if (ctx) lines.push(ctx.slice(0, 220));
      // Amber/yellow like the UI "unfilled zone" legend (not red error).
      mark(doc, pages[z.page - 1], expand(zoneRect(z), 3), lines, "check", PDFLib);
    });
    (plan.skipped || []).forEach(function (s) {
      var z = zones[s.zone];
      if (!z || !z.page) return;
      var d = normalizeDecision(decisions && decisions[s.zone]);
      var ans = plan.answers[s.answer] || {};
      var head = "[" + ans.ref + "] " + String(ans.label || "").slice(0, 70);
      if (d && (d.status === "edited" || d.status === "accepted")) {
        var typed = [head, "Zone " + s.zone, "Statut  saisie manuelle"];
        if (d.op) typed.push("Écriture  " + d.op);
        if (typeof d.text === "string" && d.text) typed.push(d.text.slice(0, 80));
        mark(doc, pages[z.page - 1], expand(zoneRect(z), 1.5), typed, "manual", PDFLib);
        return;
      }
      var what = s.why === "signature" ? "Statut  à signer à la main" : "Statut  à remplir à la main (do_not_fill)";
      mark(doc, pages[z.page - 1], expand(zoneRect(z), 3), [head, "Zone " + s.zone, what], "hand", PDFLib);
    });
  }

  // validateAnswers is the slow part of a run (~2 s on a large form) and its
  // result only depends on the answers and zone map objects. The review
  // preview re-runs with the same objects after every decision, so reuse it.
  var validationCache = typeof WeakMap === "function" ? new WeakMap() : null;
  function validateCached(data, zmap) {
    if (!validationCache || !data || typeof data !== "object" || !zmap || typeof zmap !== "object") {
      return validateAnswers(data, zmap);
    }
    var hit = validationCache.get(data);
    if (hit && hit.zmap === zmap) return hit.checked;
    var checked = validateAnswers(data, zmap);
    validationCache.set(data, {zmap: zmap, checked: checked});
    return checked;
  }

  async function run(pdfBytes, zmap, data, PDFLib, opts) {
    opts = opts || {};
    var checked = validateCached(data, zmap);
    if (checked.errors.length) {
      return {errors: checked.errors, warnings: checked.warnings, feedback: formatForGem(checked.errors)};
    }
    var plan = buildPlan(zmap, data, checked.fit);
    var decisions = opts.decisions || {};
    var zones = {};
    zmap.zones.forEach(function (z) { zones[z.id] = z; });
    // Full fill when decisions omitted (initial preview). When decisions are
    // passed (even {}), only accepted|edited (+ yellow manual ops) are written,
    // plus pending ops when opts.keepPending (review preview).
    var writeOps = Object.prototype.hasOwnProperty.call(opts, "decisions")
      ? applyDecisionOverrides(plan.ops, decisions, zones, !!opts.keepPending)
      : plan.ops.slice();
    var reviewCopy = opts.decisionReview ? pdfBytes.slice(0) : null;
    var filled = await fillPdf(pdfBytes.slice(0), writeOps, zones, PDFLib, opts.fonts);
    var filledBytes = await filled.doc.save();
    if (opts.skipReview) {
      return {
        errors: [], warnings: checked.warnings, plan: plan, results: filled.results,
        items: reviewItems(plan, zmap, filled.results),
        filled: filledBytes, review: null
      };
    }
    var reviewBase = filled;
    if (reviewCopy) reviewBase = await fillPdf(reviewCopy, plan.ops, zones, PDFLib, opts.fonts);
    var reviewDoc = await PDFLib.PDFDocument.load(await reviewBase.doc.save());
    reviewOn(reviewDoc, plan, zmap, reviewBase.results, PDFLib, decisions);
    var reviewBytes = await reviewDoc.save();
    return {
      errors: [], warnings: checked.warnings, plan: plan, results: filled.results,
      items: reviewItems(plan, zmap, filled.results),
      filled: filledBytes, review: reviewBytes
    };
  }

  return {
    norm: norm, similarity: similarity, validateAnswers: validateAnswers, buildPlan: buildPlan,
    run: run, formatForGem: formatForGem,
    normalizeDecision: normalizeDecision, decisionStatus: decisionStatus,
    applyDecisionOverrides: applyDecisionOverrides
  };

}


  function buildClientBundle() {
    var parts = [
      "(" + clientCoreUtilsFactory.toString() + ")(window);",
      "var Prepare = (" + prepareModuleFactory.toString() + ")(); window.Prepare = Prepare;",
      "var Run = (" + runModuleFactory.toString() + ")(); window.Run = Run;"
    ];
    return parts.join("\n").replace(/<\/script/gi, "<\\/script");
  }

  return {
    buildClientBundle: buildClientBundle
  };
})();
