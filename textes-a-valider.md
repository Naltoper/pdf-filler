# Textes de l'appli — à valider un par un

Statut : ✅ validé · ⏳ à valider · ✏️ à modifier
Rien n'est écrit dans l'Apps Script tant que tout n'est pas validé.

## A. En-tête

| # | Où | Avant | Proposé | Statut |
|---|---|---|---|---|
| A1 | Sur-titre | Airbus Helicopters · Quality & Survey Automation | Airbus Helicopters · Quality & Survey Automation (inchangé) | ✅ |
| A2 | Titre | Questionnaire filling | Questionnaire filling (inchangé) | ✅ |
| A3 | Pastille confidentialité | PDFs and JSON files stay in this browser, including after a reload. | Your files stay on this computer. Nothing is uploaded. | ⏳ |
| A4 | Bulle d'aide de la pastille | Zero server upload: all PDF and JSON processing runs locally in your browser. | The form and the answers are handled inside your browser. They stay on this computer until you click Reset workspace. | ✅ |
| A5 | Bouton | Reset workspace | Reset workspace (inchangé) | ✅ |
| A6 | Confirmation du bouton | Clear the files kept in this browser? | Reset the workspace? This removes the current form, Gemini's answers and your review choices from this browser. | ⏳ |

## B. Étape 1

| # | Où | Avant | Proposé | Statut |
|---|---|---|---|---|
| B1 | Titre | Prepare the zones | Mark the answer spaces | ⏳ |
| B2 | Étiquette | Detection | Automatic | ⏳ |
| B3 | Explication | Drop the blank PDF questionnaire. The detector maps interactive and flat zones automatically and generates zones.pdf and zones.txt for @pdf-survey-answer. | Drop the blank questionnaire. The app finds every box and line where an answer can go and gives each one a number, so that Gemini can say exactly where each answer belongs. | ✅ |
| B4 | Zone de dépôt, titre | Drop the blank PDF | Drop the blank PDF here | ⏳ |
| B5 | Zone de dépôt, aide | Drag & drop the file here, or browse from your computer below. Detection starts automatically. | Or choose it below. Use the empty form, not a filled-in or signed copy. | ⏳ |
| B6 | Légende | Checkbox / Text field / Checkbox or text | Box to tick / Space to write / Tick or write | ⏳ |
| B7 | Cadre vide à droite | Previews of zones.pdf and zones.txt will appear here once a blank PDF is loaded. | The numbered form will appear here. You will give it to Gemini in step 2. | ⏳ |
| B8 | Statut au chargement | Loading PDF libraries… | Getting ready… | ⏳ |
| B9 | Statut prêt | Ready. Drop a PDF. | Ready. Drop the blank PDF. | ⏳ |
| B10 | Statut pendant le travail | Detecting zones… | Marking the answer spaces… | ⏳ |
| B11 | Statut terminé | 527 zones (381 checkboxes, 146 text fields, 0 checkbox or text). Map 207c34ba. | Done: 527 answer spaces found (381 boxes to tick, 146 spaces to write). Now go to step 2. | ⏳ |
| B12 | Statut après rechargement de la page | PDF restored: form.pdf. | Back where you left off: form.pdf. | ⏳ |
| B13 | Statut si fichier déposé trop tôt | File received: form.pdf. PDF libraries are still loading… | Got form.pdf. Still getting ready, it will start in a moment… | ⏳ |
| B14 | Statut si clic avant d'avoir choisi un PDF (était en français) | Choisis d'abord un PDF. | Choose the blank PDF first. | ⏳ |
| B15 | Statut si le fichier n'arrive pas | The page did not receive the file. Try again. | The file did not come through. Please drop it again. | ⏳ |
| B16 | Statut si quelque chose n'a pas chargé | The detector is not loaded. Reload the page. / The PDF libraries did not load. | Something did not load. Reload the page. / Something did not load. Check your internet connection and reload the page. | ⏳ |

## C. Étape 2

| # | Où | Avant | Proposé | Statut |
|---|---|---|---|---|
| C1 | Titre | Ask the skill | Get the answers from Gemini | ⏳ |
| C2 | Étiquette | AI Assistant | AI assistant | ⏳ |
| C3 | Explication | Generate the structured JSON answers from your Airbus Helicopters knowledge base using the detected zone map. | Gemini reads the numbered form and answers each question from the Airbus Helicopters quality documents. | ⏳ |
| C4 | Action 1 | Action 1 · Export — Download zones.pdf and zones.txt generated in Step 01. | 1 · Download — Download the two files from step 1 (zones.pdf and zones.txt). | ⏳ |
| C5 | Action 2 | Action 2 · Generate — Open @pdf-survey-answer and provide both files to generate the answers JSON. | 2 · Ask Gemini — In Gemini, open @pdf-survey-answer and attach both files. It replies with a block of text. | ⏳ |
| C6 | Action 3 | Action 3 · Import — Copy the skill reply (fenced code block or raw JSON) and paste it into Step 03 below. | 3 · Paste — Copy Gemini's whole reply and paste it in step 3 below. | ⏳ |
| C7 | Note optionnelle | Optional source citations: run @pdf-survey-sources on the generated answers JSON, then paste its reply into Step 3 bis to display audit justifications on each review card. | Optional — see where each answer comes from: give that same reply to @pdf-survey-sources, then paste its reply in step 3 bis. | ⏳ |

## D. Étape 3 (avant la revue)

| # | Où | Avant | Proposé | Statut |
|---|---|---|---|---|
| D1 | Titre | Fill the form | Check the answers | ⏳ |
| D2 | Étiquette | Validation & Fill | Your review | ⏳ |
| D3 | Explication | The blank PDF and zones.json are linked automatically from Step 01. Paste the @pdf-survey-answer reply below to validate and open the interactive review cockpit. | Paste Gemini's reply. The form is filled in right away, then you check each answer before downloading the final PDF. | ⏳ |
| D4 | Libellé de la case | Paste the @pdf-survey-answer reply | Gemini's reply (@pdf-survey-answer) | ⏳ |
| D5 | Texte grisé dans la case | Paste the @pdf-survey-answer reply here. Markdown code blocks (```json ... ```) are automatically parsed. | Paste Gemini's whole reply here. | ⏳ |
| D6 | Statut prêt | Ready. Paste the @pdf-survey-answer reply. | Ready. Paste Gemini's reply. | ⏳ |
| D7 | Statut pendant le remplissage | Reading the files… / Filling… | Filling in the form… | ⏳ |
| D8 | Statut terminé | 139 answers written, 3 empty, 374 zones with no answer, 3 warning(s), 2 zone(s) left to fill by hand (2 signature) in purple. Accept or refuse each written zone, then download the validated PDF. | 139 answers filled in. Check each one below (accept, refuse or edit), then download the validated PDF. Also: 2 to sign by hand (purple). Empty spaces are in yellow: click one to fill it yourself. | ⏳ |
| D9 | Statut si la réponse est coupée | This reply is not valid JSON. Copy the @pdf-survey-answer code block and paste it again. | This reply looks incomplete. In Gemini, copy the whole reply again and paste it here. | ⏳ |
| D10 | Statut si ce n'est pas la bonne réponse | This JSON has no answers list. Paste the @pdf-survey-answer reply. | This is not a reply from @pdf-survey-answer. Paste the reply from that one. | ⏳ |
| D11 | Statut si aucune réponse | The answers list is empty. | Gemini's reply has no answers in it. | ⏳ |
| D12 | Statut s'il manque quelque chose | Still missing the PDF and zones.json and the @pdf-survey-answer reply. | Still missing the PDF and step 1 and Gemini's reply. | ⏳ |
| D13 | Statut si erreurs dans la réponse de Gemini | 78 error(s). The first: answers/0: 'zone' is a required property | Gemini's reply has 78 problem(s), so the form was not filled. Download the message below, send it to Gemini in the same chat, then paste its new reply here. | ⏳ |
| D14 | Nom du fichier à renvoyer à Gemini | form-skill-feedback.txt | form-message-for-gemini.txt | ⏳ |
| D15 | Cadre vide à droite | If schema or zone validation detects an issue, a ready-to-paste correction file for the skill will appear here. | If Gemini's reply has a problem, a message to send back to Gemini will appear here. | ⏳ |
| D16 | Statut après rechargement | Files restored. You can run Fill again. | Back where you left off. | ⏳ |
| D17 | Légende | In review / Unfilled zone / Accepted / Edited / Refused / Signature / by hand | Being checked / Empty: click to fill / Accepted / Edited / Refused / Sign or fill by hand | ⏳ |

## E. Étape 3 bis (sources)

| # | Où | Avant | Proposé | Statut |
|---|---|---|---|---|
| E1 | Bouton dépliant | Step 3 bis — Audit Sources | Step 3 bis — Where each answer comes from | ⏳ |
| E2 | Explication | Paste the @pdf-survey-sources reply so each review card displays the exact reference behind the proposed answer. | Paste the reply from @pdf-survey-sources. Each answer will then show the document it comes from, to help you check it. | ⏳ |
| E3 | Libellé de la case | Paste the @pdf-survey-sources reply | Reply from @pdf-survey-sources | ⏳ |
| E4 | Texte grisé dans la case | Paste the @pdf-survey-sources reply here. Markdown code blocks are accepted. | Paste the whole reply here. | ⏳ |
| E5 | Statut par défaut | Optional. Paste after the answers if you have a sources reply. | Optional. Paste it after Gemini's answers. | ⏳ |
| E6 | Statut chargé | 144 source(s) loaded. | 144 answer sources added. | ⏳ |
| E7 | Statut réponse coupée | This reply is not valid JSON. Copy the @pdf-survey-sources code block and paste it again. | This reply looks incomplete. Copy the whole @pdf-survey-sources reply again and paste it here. | ⏳ |
| E8 | Statut mauvaise réponse | This JSON is not a sources reply. It needs a zone_map and a sources list. | This is not a reply from @pdf-survey-sources. | ⏳ |
| E9 | Statut réponses collées au mauvais endroit | This looks like an answers file. Paste answers above, and keep sources in Step 3 bis. | This is Gemini's answers reply. Paste it in the box above, not here. | ⏳ |
| E10 | Statut liste vide | The sources list is empty. | This reply has no sources in it. | ⏳ |
| E11 | Statut supprimé | Sources cleared. | Sources removed. | ⏳ |

## F. Écran de revue

| # | Où | Avant | Proposé | Statut |
|---|---|---|---|---|
| F1 | Aide clavier | Enter = Accept · Del = Refuse | Enter accepts · Delete refuses · Click any space on the form to change it | ⏳ |
| F2 | Bouton 2 | Download decision review | Download review report | ⏳ |
| F3 | Bouton 3 | Download full fill | Download unchecked version | ⏳ |
| F4 | Bulle d'aide bouton 1 | (aucune) | The final form: only the answers you accepted or edited | ⏳ |
| F5 | Bulle d'aide bouton 2 | (aucune) | The form with a note on each space: accepted, edited, refused or empty | ⏳ |
| F6 | Bulle d'aide bouton 3 | Every proposed answer, without your review choices | Every answer from Gemini, before your checks | ⏳ |
| F7 | Titre de la liste | To review | To check | ⏳ |
| F8 | Titre de la 2e liste | Done | Checked | ⏳ |
| F9 | Liste vide (tout vérifié) | Every written answer has been reviewed. | All answers are checked. You can download the validated PDF. | ⏳ |
| F10 | 2e liste vide | Nothing reviewed yet. | Nothing checked yet. | ⏳ |
| F11 | Aperçu en cours | Drawing the form… / Updating preview… | Showing the form… / Updating the form… | ⏳ |
| F12 | Aperçu à jour | Preview updated. (3 zone(s) may overflow.) | Form updated. (3 answer(s) may be too long for their space.) | ⏳ |
| F13 | Alerte sur une carte | Text may overflow this zone. | This text may be too long for its space. | ⏳ |
| F14 | Après « Accept / Refuse all » | Accepted all remaining answers (149). / Refused all remaining answers (149). | 149 answer(s) accepted. / 149 answer(s) refused. | ⏳ |
| F15 | Après « Reset all choices » | All accept / refuse / edit choices were cleared. Every written answer is back to review. | Your choices were cleared. Every answer is back in the list to check. | ⏳ |
| F16 | Pendant un téléchargement | Building the PDF… | Preparing the PDF… | ⏳ |
| F17 | Confirmation PDF validé incomplet | 149 pending will be omitted from the validated PDF. Continue with a partial download? | 149 answer(s) are not checked yet and will be left out of the PDF. Download anyway? | ⏳ |
| F18 | Confirmation « Refuse all » | Refuse all 149 remaining answer(s)? | Refuse the 149 answer(s) not checked yet? They will be left out of the PDF. | ⏳ |
| F19 | Confirmation « Reset all choices » | Clear all 5 choice(s)? Every written answer goes back to review. | Clear your 5 choice(s)? Every answer goes back in the list to check. | ⏳ |

## G. Fenêtre d'édition sur le PDF

| # | Où | Avant | Proposé | Statut |
|---|---|---|---|---|
| G1 | Titre, zone vide | Manual fill · Z9 | Fill this space yourself · Z9 | ⏳ |
| G2 | Titre, réponse de Gemini | Edit · Z2 | Change this answer · Z2 | ⏳ |
| G3 | Titre, zone signature | Signature (by hand) · Z518 | Signature: sign on paper, or type a name here · Z518 | ⏳ |
| G4 | Titre, zone « do not fill » | To fill by hand · Z… | Gemini left this one for you · Z… | ⏳ |
| G5 | Mode texte | Text | Write text | ⏳ |
| G6 | Mode case | Checkbox tick | Tick (X) | ⏳ |
| G7 | Aide en mode case | Will draw an X in the zone | An X will be drawn in this space. | ⏳ |

## Non modifiés (volontairement)

- Les noms `zones.pdf`, `zones.txt`, `@pdf-survey-answer`, `@pdf-survey-sources` : l'utilisateur doit les retrouver tels quels.
- Les boutons Accept all remaining, Refuse all remaining, Reset all choices, Download validated PDF, Save, Cancel, Clear, Back to review, Edit, Undo.
- Les messages d'erreur détaillés envoyés à Gemini (en français, écrits pour Gemini).
