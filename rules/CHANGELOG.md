# Rules changelog

> All figures below come from **simulated data** (see the README). They show how the calibration loop works, not real-world accuracy.

## v2 (2026-12-22), calibrated from v1

Fitted by `scripts/calibrate.mjs` (same code as the app's "Suggest updated rules" button) on the 20 "train" records, using confirmed scope and actual hours. Every weight is pulled toward its v1 value, so it only moves as far as the data supports. Then checked on the 10 "holdout" records, which the fit never saw.

### What changed

- Subscription document pages: 0.4 → 0.45 h per page (+12%)
- Fillable fields: 0.03 → 0.031 h per field (+3%)
- Investor types: 3 → 3.15 h per type (+5%)
- Tax and AML/KYC forms: 2 → 2.1 h per form (+5%)
- Client review rounds: 2 → 2.05 h per round (+2%)
- Data export or integration: 8 → 8.5 h if yes (+6%)
- Conditional logic, Light (a few skip rules): 1.1 → 1.15 x (+5%)
- Conditional logic, Moderate (branching per investor type): 1.25 → 1.4 x (+12%)
- Conditional logic, Heavy (nested, cross-section rules): 1.5 → 1.6 x (+7%)
- Source document quality, Scanned or image-only: 1.15 → 1.25 x (+9%)
- Additional languages: 0.3 → 0.45 x per language (+50%)

Unchanged: Project setup, kickoff and handover, Signature roles, Side letters or custom variants.

### Accuracy before and after

"At intake" uses only what the request email said (unknowns fall back to defaults), which is what an estimator really has. "Confirmed scope" uses the full scope known after kickoff, so it isolates the rule weights from missing information.

| Records | Mean abs. error v1 | v2 | Mean signed error v1 | v2 | Within ±20% v1 | v2 |
|---|---|---|---|---|---|---|
| Holdout, at intake | 30.3% | 18.9% | -30.3% | -14.3% | 40% | 60% |
| Holdout, confirmed scope | 24.3% | 11.6% | -24.3% | -7.0% | 40% | 100% |
| Train, at intake | 24.2% | 16.5% | -23.5% | -4.4% | 45% | 70% |
| Train, confirmed scope | 21.9% | 8.1% | -21.9% | -4.0% | 45% | 95% |

Negative signed error means underestimating. The gap between "at intake" and "confirmed scope" is the cost of starting without complete information: better weights cannot remove it, asking the client the right questions can.

### Caveat

The simulated "actual" hours come from a hidden model with the same structure as the rules plus noise, so a fit like this is expected to work well here. Real data will be messier; the loop is what carries over, not these numbers.

## v1 (2026-12-22), baseline

Starting assumptions, not fitted to any data.
