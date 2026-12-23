// node apps-script-test/test-feedback.js — merge rules of the Gemini feedback CSV.
const { clientCoreUtilsFactory } = require("./client-utils.js");
const g = {};
clientCoreUtilsFactory(g);
function assert(c, m) { if (!c) { console.error("FAIL: " + m); process.exit(1); } }
const row = (q, st, ok, gem) => ({ question: q, status: st, correct_answer: ok || "", gemini_answer: gem || "" });
const find = (rows, q) => rows.find(r => g.feedbackKey(r.question) === g.feedbackKey(q));

const march = g.feedbackMerge([], [
  row("ISO certification", "changed", "EN 9100, ISO 9001", "EN 9100"),
  row("Number of employees", "changed", "3 500", "1 000 or more"),
  row("Any suspended or expired approvals?", "refused", "", "ticked: YES"),
  row("Quality contact fax", "refused", "", "+33 4 42 85 85 00"),
  row("Website", "changed", "www.airbus.com/helicopters", "www.airbus.com"),
  row("Claims contact · Name / phone / e-mail", "filled", "Not applicable", "")
], "FO61", "2026-03-10T09:00:00Z");
assert(march.summary.added === 6, "march added " + JSON.stringify(march.summary));

// round trip through CSV, including commas, quotes and accents
const csv = g.feedbackToCsv(march.rows);
const back = g.feedbackParse(csv);
assert(!back.error && back.rows.length === 6, "round trip");
assert(find(back.rows, "ISO certification").correct_answer === "EN 9100, ISO 9001", "comma kept");

const june = g.feedbackMerge(back.rows, [
  row("ISO  certification!", "changed", "EN 9100, ISO 9001, ISO 14001", "EN 9100, ISO 9001"),   // 1
  row("Number of employees", "refused", "", "3 500"),                                            // 2
  row("Any suspended or expired approvals?", "changed", "ticked: NO", "ticked: YES"),          // 3
  row("Quality contact fax", "refused", "", "+33 4 42 85 85 99"),                                // 4
  row("Claims contact · Name / phone / e-mail", "filled", "J. Martin", "")                       // 6
], "FO69", "2026-06-02T14:00:00Z");
const r = june.rows;
assert(find(r, "ISO certification").correct_answer === "EN 9100, ISO 9001, ISO 14001" && find(r, "ISO certification").seen === 2, "1 newest correction wins");
assert(find(r, "Number of employees").correct_answer === "3 500" && find(r, "Number of employees").status === "changed" && find(r, "Number of employees").seen === 2, "2 refusal keeps correction");
assert(find(r, "Any suspended or expired approvals?").status === "changed" && find(r, "Any suspended or expired approvals?").correct_answer === "ticked: NO", "3 correction replaces refusal");
assert(find(r, "Quality contact fax").gemini_answer === "+33 4 42 85 85 99" && find(r, "Quality contact fax").updated === "2026-06-02T14:00:00Z", "4 newest refusal");
assert(find(r, "Website").updated === "2026-03-10T09:00:00Z", "5 untouched");
assert(find(r, "Claims contact · Name / phone / e-mail").correct_answer === "J. Martin", "6 filled replaced");
assert(june.summary.updated === 4 && june.summary.kept === 1, "june summary " + JSON.stringify(june.summary));

// same form merged twice: nothing counted again
const again = g.feedbackMerge(r, [row("Quality contact fax", "refused", "", "+33 4 42 85 85 99")], "FO69", "2026-06-02T15:00:00Z");
assert(again.summary.unchanged === 1 && find(again.rows, "Quality contact fax").seen === 2, "no double count");

// Excel (French) re-save with ";" separators
const semi = "\uFEFFquestion;correct_answer;gemini_answer;status;updated;form;seen\r\nWebsite;www.x.com;;changed;2026-03-10T09:00:00Z;FO61;1\r\n";
assert(g.feedbackParse(semi).rows[0].correct_answer === "www.x.com", "semicolon csv");
assert(g.feedbackParse("a,b\n1,2").error, "wrong file rejected");
console.log("feedback merge ok");
