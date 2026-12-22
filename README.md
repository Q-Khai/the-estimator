# The Estimator

Scope incoming client requests faster and more consistently, and get more accurate over time.

> **All data in this project is simulated.** No real client, fund or company data is used.

**Status:** work in progress. A full README (problem, approach, limitations) will follow.

**Try it:** pick a sample request at the top of the page, click **Show pre-generated reading**, review it, then **Apply to form**.

## Run locally

Requires Node.js 18 or later. No dependencies to install.

```bash
npm start   # serves the app at http://localhost:8080
npm test    # runs all tests
npm run generate:samples   # rebuilds the simulated sample data
npm run calibrate          # refits rules v2 from the sample log
```

## How the estimate is computed

Hours = (base hours + additive factor hours) x complexity multipliers, rounded to 0.5h.
All weights live in versioned rules files in [`rules/`](rules/). The calculation is deterministic and does not use AI.

## Reading the request with AI

Claude reads the client's request and proposes a value for each scope factor, quoting the sentence it relied on. When the request does not say, it leaves the factor empty instead of guessing, so the gap becomes a question for the client. It never estimates hours. A person reviews the reading and clicks **Apply to form**; the rules then compute the estimate.

- **Checks on every reading** ([`js/ai-reader.js`](js/ai-reader.js)): each value must be valid for the rules (out-of-range values are dropped), and each quote must appear in the request text; a quote that does not is flagged for review.
- **Live reading uses your own key.** Paste an Anthropic API key into the page. It stays in the page's memory only, is sent only to Anthropic's API, and is gone when the page is closed or reloaded. Calls go from the browser with the official SDK (`@anthropic-ai/sdk`, loaded from esm.sh), model `claude-opus-5-6`, structured outputs (a JSON schema built from the rules) and the server-side refusal fallback. Claude Opus 5.6 requires your organization to allow 30-day data retention.
- **Pre-generated readings for the 30 samples** ([`data/readings.json`](data/readings.json)) let you see the step without a key. They were written by Claude (in Claude Code, during development) from the request text alone, following the same instructions and output format as the live reader. They are **not** output of the app's API call, and a live reading can differ.

**Limits, stated plainly:**

- The live API path was **not run against the real API** during development (no key was used). It is written to the official SDK and documentation and covered by tests with a stand-in SDK (request shape, response parsing, error messages). The SDK loading and client set-up were checked in a browser.
- The pre-generated readings match the factors each sample states on all 330 factor values. That number says little about accuracy: the sample emails are built from fixed sentence templates, so they are easy to read. Real client emails are messier.

## Estimate log

Every estimate can be saved to the log together with the client's request text. When the work is done, enter the actual hours: the log shows each estimate's error and, across all completed entries, the mean absolute error, the share within ±20% and whether the rules tend to over- or underestimate. The log is pre-loaded with the 30 simulated sample records below, so the measurement can be seen straight away.

- The log is stored in the browser (localStorage) only. Nothing is sent to a server.
- **Export CSV** saves the whole log, including the request text and the stated and confirmed factor values. **Import CSV** adds entries from such a file (an entry with the same id is replaced). Rows with invalid numbers are rejected with the row number and nothing is changed.
- **Open** puts a logged request back into the form to review or re-estimate it.

## Questions for the client

Every factor the request did not mention is listed as an assumption, together with a ready-made question to send the client. **Copy as email** puts them into a short reply. The questions are fixed templates (no AI), so everyone asks for missing information in the same words.

## Improving the rules over time

Rules are versioned files: [`rules/rules.v1.json`](rules/rules.v1.json) is the starting baseline and [`rules/rules.v2.json`](rules/rules.v2.json) was calibrated from the log. What changed and why is in [`rules/CHANGELOG.md`](rules/CHANGELOG.md). The app uses the newest version by default and every logged estimate records which version produced it.

The loop, all inside the app (section 5, "Improve the rules"):

1. **Measure.** Each rules version is scored on 10 held-out records it was never fitted on, both with the information the client's email gave ("at intake") and with the full scope confirmed later.
2. **Suggest.** "Suggest updated rules from the log" refits the weights of the active version from completed entries with confirmed scope. Errors are measured in relative terms and every weight is pulled toward its current value, so with little data it only moves as far as the data clearly supports. The structure of the rules never changes, only the numbers.
3. **Approve.** The suggestion is shown as a list of weight changes plus its score on the held-out records. Nothing changes until a person approves it; it then becomes a new version (kept in this browser), and past estimates keep the version they were made with.

`npm run calibrate` runs the same code from the command line and writes `rules.v2.json` and the changelog.

On the simulated data, mean absolute error on the held-out records fell from 30.3% (v1) to 18.9% (v2) at intake, and from 24.3% to 11.6% with the full scope confirmed. These figures come from simulated data only; see the caveat in the changelog.

The difference between "at intake" and "confirmed scope" is the cost of missing information. Better weights cannot remove it; asking the client the right questions can, which is why the app also drafts those questions.

User estimates count toward calibration only when they have confirmed scope. In this version, that means sample records (which carry confirmed scope); estimates you save keep their stated factors only.

## Sample data (simulated)

[`data/samples.json`](data/samples.json) holds 30 invented client requests for digitizing fund subscription documents, made by [`scripts/generate-samples.mjs`](scripts/generate-samples.mjs) (`npm run generate:samples`, fixed seed so the output is repeatable). For each request the script:

1. Draws the request's real scope (pages, investor types, tax forms and so on) from plausible ranges.
2. Writes an email-style request that states most of the scope and leaves 0 to 3 items out, as real client emails often do.
3. Estimates it with rules v1 using only what the email says. Missing items fall back to the rule defaults and are flagged as assumptions.
4. Makes the "actual" hours from a separate hidden model with different weights, plus random noise (about ±12%). That model exists only to simulate how long the work took. The app and any calibration never read it; they only see the logged scope and actual hours, as a real team would.

The first 20 records by date are used to tune the rules; the last 10 are held out to check whether the tuning helps. Any accuracy figure in this project is measured on this simulated data only.
