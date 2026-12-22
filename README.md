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
