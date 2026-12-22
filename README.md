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

## Sample data (simulated)

[`data/samples.json`](data/samples.json) holds 30 invented client requests for digitizing fund subscription documents, made by [`scripts/generate-samples.mjs`](scripts/generate-samples.mjs) (`npm run generate:samples`, fixed seed so the output is repeatable). For each request the script:

1. Draws the request's real scope (pages, investor types, tax forms and so on) from plausible ranges.
2. Writes an email-style request that states most of the scope and leaves 0 to 3 items out, as real client emails often do.
3. Estimates it with rules v1 using only what the email says. Missing items fall back to the rule defaults and are flagged as assumptions.
4. Makes the "actual" hours from a separate hidden model with different weights, plus random noise (about ±12%). That model exists only to simulate how long the work took. The app and any calibration never read it; they only see the logged scope and actual hours, as a real team would.

The first 20 records by date are used to tune the rules; the last 10 are held out to check whether the tuning helps. Any accuracy figure in this project is measured on this simulated data only.
