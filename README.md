# The Estimator

Scope incoming client requests faster and more consistently, and get more accurate over time.

> **All data in this project is simulated.** No real client, fund or company data is used.

**Status:** work in progress. A full README (problem, approach, limitations) will follow.

## Run locally

Requires Node.js 18 or later. No dependencies to install.

```bash
npm start   # serves the app at http://localhost:8080
npm test    # runs the estimation engine tests
```

## How the estimate is computed

Hours = (base hours + additive factor hours) x complexity multipliers, rounded to 0.5h.
All weights live in one file: [`rules/rules.v1.json`](rules/rules.v1.json). The calculation is deterministic and does not use AI.

## Estimate log

Every estimate can be saved to the log together with the client's request text. When the work is done, enter the actual hours: the log shows each estimate's error and, across all completed entries, the mean absolute error, the share within ±20% and whether the rules tend to over- or underestimate. The log is pre-loaded with the 30 simulated sample records below, so the measurement can be seen straight away.

- The log is stored in the browser (localStorage) only. Nothing is sent to a server.
- **Export CSV** saves the whole log, including the request text and the stated and confirmed factor values. **Import CSV** adds entries from such a file (an entry with the same id is replaced). Rows with invalid numbers are rejected with the row number and nothing is changed.
- **Open** puts a logged request back into the form to review or re-estimate it.

## Sample data (simulated)

[`data/samples.json`](data/samples.json) holds 30 invented client requests for digitizing fund subscription documents, made by [`scripts/generate-samples.mjs`](scripts/generate-samples.mjs) (`npm run generate:samples`, fixed seed so the output is repeatable). For each request the script:

1. Draws the request's real scope (pages, investor types, tax forms and so on) from plausible ranges.
2. Writes an email-style request that states most of the scope and leaves 0 to 3 items out, as real client emails often do.
3. Estimates it with rules v1 using only what the email says. Missing items fall back to the rule defaults and are flagged as assumptions.
4. Makes the "actual" hours from a separate hidden model with different weights, plus random noise (about ±12%). That model exists only to simulate how long the work took. The app and any calibration never read it; they only see the logged scope and actual hours, as a real team would.

The first 20 records by date are used to tune the rules; the last 10 are held out to check whether the tuning helps. Any accuracy figure in this project is measured on this simulated data only.
