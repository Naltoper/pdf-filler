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

if (typeof module === "object" && module.exports) module.exports = { clientCoreUtilsFactory: clientCoreUtilsFactory };
