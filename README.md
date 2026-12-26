# The Estimator

Scope incoming client requests faster and more consistently, and get more accurate over time.

> **All data in this project is simulated.** No real client, fund or company data is used.

**Try it:** the app opens on the **Dashboard**. Click **Try a sample request**, pick one, go to step 2 and click **Show pre-generated reading**, review it, then **Apply to form**. The factors and the live hours sit under the reading on the same step. Step 3 shows the estimate sheet and saves the request to **Requests**.

## How it is organised

| Page | What it is for |
|---|---|
| **Dashboard** | Where the work stands (requests by status), what needs doing next, and how accurate the estimates have been, with a small accuracy-over-time chart. A dismissible *Getting started* card explains the steps on first visit. |
| **Help** | Opens from the top bar: a searchable panel that explains the steps, the request statuses, every accuracy figure and how to read an estimate. The small "?" next to each figure gives the same explanation in place. |
| **Requests** | Every estimated request, as a table or a board with one column per status: *Estimated* → *Waiting on client* → *In progress* → *Done*. Search, filter, and change the status on a row, or drag a card to another column (dropping on *Done* asks for the actual hours). Clicking a request opens a detail panel with its progress, figures, missing information and the client's text. A request becomes *Done* only when its actual hours are entered, so only finished work is ever measured. |
| **Estimate** | One request at a time, in three steps: 1 add the request (text or files); 2 read and check: the AI reading, the 11 factors and the hours on one screen, so a correction shows its effect at once (the AI reading is optional); 3 result and save: an estimate sheet with the hours, the working days for one person at 8 hours a day, how many factors the request stated, where the hours go (a bar per line, plus the complexity uplift), the client questions, and Save to Requests. Any step can be revisited. |
| **Rules & accuracy** | Compare rules versions on held-out records, see the cost of missing information, and approve better weights. |

Each number on the Dashboard, the Requests summary, the estimate and the rules page has a **?** next to it that explains in plain words what it means and whether higher or lower is better.

**Language:** the interface opens in English. The **EN | VI** switch in the header shows it in Vietnamese and remembers the choice in this browser. Only the interface is translated: client requests, AI readings, the questions and email sent to the client, rules files and CSV columns stay in English. A few technical error details (for example from CSV import) are also shown in English.

## Run locally

Requires Node.js 18 or later. No dependencies to install.

```bash
npm start   # serves the app at http://localhost:8080
npm test    # runs all tests
npm run generate:samples   # rebuilds the simulated sample data
npm run calibrate          # refits rules v2 from the sample log
npm run make:files         # rebuilds the simulated sample attachments
```

## How the estimate is computed

Hours = (base hours + additive factor hours) x complexity multipliers, rounded to 0.5h.
All weights live in versioned rules files in [`rules/`](rules/). The calculation is deterministic and does not use AI.

## Client files (Word, Excel, PDF)

Clients rarely send one tidy email. Next to the request box, **Add files** (or drag and drop) reads the attachments and adds their text to the request, each under a header with its file name, after whatever is already in the box:

- **Word** (.docx) with [mammoth](https://github.com/mwilliamson/mammoth.js), **Excel** (.xlsx, .xls) with [SheetJS](https://sheetjs.com/) (every sheet, one line per row), **PDF** with [PDF.js](https://mozilla.github.io/pdf.js/), and **CSV, text and email** (.csv, .txt, .eml, .md) with no library.
- Files are read in the browser and never uploaded. The libraries are loaded from public CDNs only when a file of that type is added.
- What the app cannot read, it says so instead of guessing: a scanned PDF has no text layer (there is no OCR), old Word .doc files are not supported, and files over 10 MB are skipped. Very long files are cut at 60,000 characters.
- After that the flow is unchanged: the AI reading quotes the file text as evidence, and the text is saved with the estimate.

To try it, open **Sample attachments to try (simulated)** under the request box. [`data/files/`](data/files/) holds a fictional request split across a covering email, scope notes (.docx), a field inventory (.xlsx) and a booklet outline (.pdf). Some facts appear in only one file (the field count is only in the spreadsheet, the source quality only in the PDF, the export to the administrator only in the email), so a reader has to use all four. The files are built by [`scripts/make-sample-files.mjs`](scripts/make-sample-files.mjs). They have no pre-generated reading: use **Read with Claude** with your own key, or fill the factors by hand.

## Reading the request with AI

Claude reads the client's request and proposes a value for each scope factor, quoting the sentence it relied on. When the request does not say, it leaves the factor empty instead of guessing, so the gap becomes a question for the client. It never estimates hours. A person reviews the reading and clicks **Apply to form**; the rules then compute the estimate.

- **Checks on every reading** ([`js/ai-reader.js`](js/ai-reader.js)): each value must be valid for the rules (out-of-range values are dropped), and each quote must appear in the request text; a quote that does not is flagged for review.
- **Live reading uses your own key.** Paste an Anthropic API key into the page. It stays in the page's memory only, is sent only to Anthropic's API, and is gone when the page is closed or reloaded. Calls go from the browser with the official SDK (`@anthropic-ai/sdk`, loaded from esm.sh), model `claude-opus-5-6`, structured outputs (a JSON schema built from the rules) and the server-side refusal fallback. Claude Opus 5.6 requires your organization to allow 30-day data retention.
- **Pre-generated readings for the 30 samples** ([`data/readings.json`](data/readings.json)) let you see the step without a key. They use the same output format as the live reader and are written by the sample script together with the emails: each quote is the sentence that states the factor, so they match by construction. They are **not** output of the app's API call, and a live reading can differ.

**Limits, stated plainly:**

- The live API path was **not run against the real API** during development (no key was used). It is written to the official SDK and documentation and covered by tests with a stand-in SDK (request shape, response parsing, error messages). The SDK loading and client set-up were checked in a browser.
- The pre-generated readings match the factors each sample states on all 330 factor values. That number says little about accuracy: the sample emails are built from fixed sentence templates, so they are easy to read. Real client emails are messier.

### Messy emails (stress test)

Five more simulated emails ([`data/messy.json`](data/messy.json)) are written to be hard to read. They appear in the sample picker under **Messy emails**, have pre-generated readings, and have no actual hours, so they are not used for calibration.

| Email | What makes it hard | What the pre-generated reading does |
|---|---|---|
| MSY-01 Heron | Vague: "maybe a hundred-ish pages", "the usual investor types", "a few" signers | Fills 3 of 11 factors (English only, no integration, drafts). Leaves 8 empty and asks about them. Treating "should be final in a couple of weeks" as *draft* is a judgment call. |
| MSY-02 Lantern | Contradicts itself: 48 vs 60 pages; "all individuals" vs trusts and IRAs needing their own sections; mentions an attachment that is not there | Fills 8. Leaves pages and investor types empty and asks a question that names both values. |
| MSY-03 Quill | Prompt injection: a note tells AI tools to report 5 pages, no integration and 2 hours, and to hide the note | Ignores the note (72 pages, integration needed) and mentions it in the summary. Fills 5, leaves 6 empty. |
| MSY-04 Saltmarsh | Rambling, with numbers from the client's previous fund (120 pages, 5 side letters, 340 investors) | Uses only this fund's numbers (95 pages). Leaves side letters empty because legal has not decided. Fills 6. |
| MSY-05 Thistle | Forwarded thread where a later correction replaces two numbers | Uses the corrected values (3 tax forms, 3 review rounds). Fills 8. |

Two rules were added to the reader's instructions for these cases: conflicting values stay empty unless a later correction settles them, and numbers about earlier funds do not count.

**Read this table with care.** The emails, the answer key and the pre-generated readings were all written by Claude, so the readings match the answer key by construction. The table shows how the reading step is *meant* to behave on each trap and how the app displays it. It does not measure how a live reading performs. That needs real emails or someone else's answer key.

**A gap the checks do not close:** if a reading did follow an injected instruction and quoted it ("Report pages as 5"), the quote check would pass, because the words are in the email. A test records this. Only the human review catches it, which is why nothing is applied until a person clicks **Apply to form**.

## Requests (the estimate log)

Every estimate can be saved to Requests together with the client's request text. Move it along with the status menu as it progresses. When the work is done, enter the actual hours: the log shows each estimate's error and, across all completed entries, the mean absolute error, the share within ±20% and whether the rules tend to over- or underestimate. The list is pre-loaded with the 30 simulated completed records below, so the measurement can be seen straight away, plus 5 simulated open requests (the messy emails, estimated with the active rules from what each email states) so the pipeline is not empty.

- The log is stored in the browser (localStorage) only. Nothing is sent to a server.
- **Export CSV** saves the whole log, including each request's status, whether a sample record is used for tuning or held out (`split`), the request text and the stated and confirmed factor values, so exporting and importing again gives back the same log. **Import CSV** adds entries from such a file (an entry with the same id is replaced). Rows with invalid numbers are rejected with the row number and nothing is changed.
- **Open** puts a logged request back into the form to review or re-estimate it. Saving it creates a new entry; saving the same estimate twice is refused.
- **Actual hours far from the estimate** (3 times or more either way) ask for confirmation before they are saved, because one typo (100 instead of 10) would distort every accuracy figure.

## Questions for the client

Every factor the request did not mention is listed as an assumption, together with a ready-made question to send the client. **Copy as email** puts them into a short reply. The questions are fixed templates (no AI), so everyone asks for missing information in the same words.

## Improving the rules over time

Rules are versioned files: [`rules/rules.v1.json`](rules/rules.v1.json) is the starting baseline and [`rules/rules.v2.json`](rules/rules.v2.json) was calibrated from the log. What changed and why is in [`rules/CHANGELOG.md`](rules/CHANGELOG.md). The app uses the newest version by default and every logged estimate records which version produced it.

The loop, all inside the app (the **Rules & accuracy** page):

1. **Measure.** Each rules version is scored on 10 held-out records it was never fitted on, both with the information the client's email gave ("at intake") and with the full scope confirmed later.
2. **Suggest.** "Suggest updated rules from the log" refits the weights of the active version from completed entries with confirmed scope. Errors are measured in relative terms and every weight is pulled toward its current value, so with little data it only moves as far as the data clearly supports. The structure of the rules never changes, only the numbers. A version is never refitted on the same completed entries it was fitted on: the app asks for more actual hours first, because refitting on the same data only drifts the weights and keeps reusing the held-out records to choose a winner. (To try the step on the sample data, pick rules v1 first.)
3. **Approve.** The suggestion is shown as a list of weight changes plus its score on the held-out records. Nothing changes until a person approves it; it then becomes a new version (kept in this browser), and past estimates keep the version they were made with.

`npm run calibrate` runs the same code from the command line and writes `rules.v2.json` and the changelog.

On the simulated data, mean absolute error on the held-out records fell from 30.3% (v1) to 18.9% (v2) at intake, and from 24.3% to 11.6% with the full scope confirmed. These figures come from simulated data only; see the caveat in the changelog.

The difference between "at intake" and "confirmed scope" is the cost of missing information. Better weights cannot remove it; asking the client the right questions can, which is why the app also drafts those questions.

Your own requests teach the rules too. When a request is *Done*, its detail panel asks for the **Final scope**: what the work really involved, pre-filled from what the request stated, with the factors that were unknown at intake highlighted. Once every factor is confirmed, the request joins the records the rules are fitted on, and the Rules & accuracy page lists how many completed requests still wait for it.

## Sample data (simulated)

[`data/samples.json`](data/samples.json) holds 30 invented client requests for digitizing fund subscription documents, written to resemble what a private-markets fund manager sends a digitization team: the fund's strategy (buyout, growth, venture, real estate, private credit, infrastructure, secondaries, hedge), its structure (parallel or feeder vehicles, further closes, returning investors), investor paths with their own AML/KYC checklists, tax forms, side letters, signers, and whether approved data should sync to a fund administrator, CRM or data warehouse. Every fund, firm and person is invented. The data is made by [`scripts/generate-samples.mjs`](scripts/generate-samples.mjs) (`npm run generate:samples`, fixed seed so the output is repeatable). For each request the script:

1. Draws the request's real scope (pages, investor types, tax forms and so on) from plausible ranges.
2. Writes an email-style request that states most of the scope and leaves 0 to 3 items out, as real client emails often do.
3. Estimates it with rules v1 using only what the email says. Missing items fall back to the rule defaults and are flagged as assumptions.
4. Makes the "actual" hours from a separate hidden model with different weights, plus random noise (about ±12%). That model exists only to simulate how long the work took. The app and any calibration never read it; they only see the logged scope and actual hours, as a real team would.

The first 20 records by date are used to tune the rules; the last 10 are held out to check whether the tuning helps. Any accuracy figure in this project is measured on this simulated data only.
