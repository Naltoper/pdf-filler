# Feedback for Gemini — the cumulative `feedback-for-gemini.csv` file

Goal: make the `@pdf-survey-answer` skill better with each questionnaire,
without a pile of files that repeat or contradict each other. There is **one**
file, `feedback-for-gemini.csv`. It lives in the skill's files, and the app
updates it at the end of each review.

## How to use it (each questionnaire)

1. Finish the review in the app (step 3).
2. Go to the **Feedback for Gemini** panel at the very end of the page, under
   the review (the **Feedback for Gemini** button in the review bar takes you there).
3. Drop the current `feedback-for-gemini.csv`, the one kept in the Gemini skill.
   The app will not build a new file without it, so the new file always
   continues the skill's version (no two versions drifting apart).
4. The app adds this questionnaire's corrections, applies the rules below, and
   downloads the new `feedback-for-gemini.csv`. It shows a short summary
   (added / updated / refusals not applied / already in the file).
5. In the Gemini skill, replace the old file with the new one.

The very first time only, when the skill has no feedback file yet, use the
small link **No feedback file yet? Start a new one** at the bottom of the panel.

## What goes in the file

Only what teaches Gemini something:

- **changed**: Gemini answered, the reviewer corrected the answer;
- **refused**: Gemini answered, the reviewer refused the answer;
- **filled**: Gemini left the space empty, the reviewer filled it in.

Not written:

- accepted answers (Gemini was already right: nothing to learn);
- question numbers and zone ids (they only mean something on one form; the
  question is named by its text, plus the table row when the same label
  repeats, e.g. `Claims / Reclamation Contact · Name / phone / e-mail`);
- names typed in signature spaces;
- the sources.

There is no "why" column for now: it would add a field to fill in by hand
during the review.

## Columns

| Column | Meaning | Example |
|---|---|---|
| `question` | question text, as printed on the form | `Address` |
| `correct_answer` | the right answer (empty for `refused`) | `Marignane airport, 13700 Marignane, France` |
| `gemini_answer` | what Gemini had proposed (empty for `filled`) | `Aéroport International Marseille Provence…` |
| `status` | `changed`, `refused` or `filled` | `changed` |
| `updated` | date and time of the last change to the row (UTC) | `2026-06-02T14:00:00Z` |
| `form` | the questionnaire it came from (PDF file name) | `FO69` |
| `seen` | in how many questionnaires this question came up in a review | `2` |

A tick is written `ticked: YES` (the ticked column's header).
The file is UTF-8 with a BOM so accents show correctly in Excel. If Excel
saves it again with `;` separators, the app still reads it.

## Rules

One row per question. Two questions are the same when their text is the same
once case, accents, spaces and punctuation are ignored. No approximate
matching: it could merge two different questions.

- **changed or filled**: always replaces the row (the most recent answer wins).
- **refused**: replaces a `refused` row, but **never** a `changed` or `filled`
  row. A refusal is often specific to one form ("leave it empty here"), so it
  must not erase a known good answer. The row's `seen` still goes up.
- **accepted**: changes nothing.
- The same questionnaire loaded twice (same form, same answer): nothing
  changes and `seen` is not counted again.

## Examples

**1. A newer correction replaces the old one**
- Before (March, FO61): `ISO certification` → correct `EN 9100, ISO 9001` · changed
- June, FO69: Gemini says `EN 9100, ISO 9001`, the reviewer corrects to `EN 9100, ISO 9001, ISO 14001`
- After: correct **`EN 9100, ISO 9001, ISO 14001`** · changed · June · FO69 · seen 2

**2. A newer refusal does not erase a good answer**
- Before (March, FO61): `Number of employees` → correct `3 500` · changed
- June, ARS-012: Gemini says `3 500`, the reviewer refuses (that form wanted the figure for one site only)
- After: still **`3 500` · changed**, only `seen` goes to 2

**3. A newer correction replaces a refusal**
- Before (March): `Any suspended or expired approvals?` → Gemini had `ticked: YES` · refused
- June: Gemini ticks `YES` again, the reviewer corrects it to `NO`
- After: correct **`ticked: NO`** · changed · June

**4. Two refusals: the most recent is kept**
- Before (March): `Quality contact fax` → Gemini `+33 4 42 85 85 00` · refused
- June: Gemini proposes `+33 4 42 85 85 99`, refused again
- After: Gemini **`+33 4 42 85 85 99`** · refused · June · seen 2

**5. Gemini finally gets it right and the answer is accepted**
- Before (March): `Website` → correct `www.airbus.com/helicopters` · changed
- June: Gemini says `www.airbus.com/helicopters`, accepted
- After: **nothing changes** (accepted answers are never written). The
  correction stays, and it is why Gemini got it right.

**6. A space filled by hand, then filled differently later**
- Before (March): `Claims contact · Name / phone / e-mail` → `Not applicable` · filled
- June: Gemini leaves it empty again, the reviewer types `J. Martin / +33 … / j.martin@…`
- After: **`J. Martin / …`** · filled · June

In short: a correction or hand-filled answer always replaces; a refusal
replaces only a refusal; an acceptance changes nothing.

## Not done yet

- The skill's instructions (`gem/PROMPT.md`, `gem/PROMPT-drive.md`) do not
  mention this file yet. A rule is needed, for example: "If
  `feedback-for-gemini.csv` has a row for the question with status `changed` or
  `filled`, answer with `correct_answer`. If the status is `refused`, do not
  answer `gemini_answer` again."
- Behaviour mistakes that come back often (wrong column ticked, text too long,
  answered where it should stay empty) are better fixed as rules in the skill's
  instructions than as rows in this file.

## Code

- Merge rules: `apps-script-test/client-utils.js` (`feedbackParse`,
  `feedbackMerge`, `feedbackToCsv`).
- What the review adds: `feedbackEntries` in `apps-script-test/Index.template.html`.
- Tests of the six examples: `node apps-script-test/test-feedback.js`.
