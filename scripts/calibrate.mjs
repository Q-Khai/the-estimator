// Fit the next rules version from the sample log and write it to the repo.
//
// Uses the same code as the app's "Suggest updated rules" button (js/calibrate.js).
// Fits on the 20 "train" records only, then checks the result on the 10 "holdout"
// records it never saw. ALL DATA IS SIMULATED.
//
// Run: node scripts/calibrate.mjs   (writes rules/rules.v2.json, rules/index.json, rules/CHANGELOG.md)

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entriesFromSamples } from '../js/log.js';
import { suggestRules, evaluate, splitForCalibration } from '../js/calibrate.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

const v1 = read('rules/rules.v1.json');
const samples = read('data/samples.json');
const { train, holdout } = splitForCalibration(entriesFromSamples(samples.records));

const { rules: v2, changes } = suggestRules(v1, train);
const DATE = '2026-12-22';
const metrics = {};
for (const [name, set] of [['train', train], ['holdout', holdout]]) {
  for (const basis of ['intake', 'confirmed']) {
    metrics[`${name}_${basis}`] = { v1: evaluate(v1, set, basis), v2: evaluate(v2, set, basis) };
  }
}

v2.status = 'approved';
v2.created = DATE;
v2.calibration.holdout_check = {
  records: holdout.map((e) => e.id),
  note: 'SIMULATED data. Mean absolute error on records the fit never saw.',
  intake: { v1: round(metrics.holdout_intake.v1.meanAbsPct), v2: round(metrics.holdout_intake.v2.meanAbsPct) },
  confirmed: { v1: round(metrics.holdout_confirmed.v1.meanAbsPct), v2: round(metrics.holdout_confirmed.v2.meanAbsPct) },
};
function round(x) { return Number(x.toFixed(4)); }

writeFileSync(join(root, 'rules', 'rules.v2.json'), JSON.stringify(v2, null, 2) + '\n');
writeFileSync(join(root, 'rules', 'index.json'), JSON.stringify({
  note: 'Rules versions shipped with the app, oldest first. The last one is the default.',
  versions: [
    { version: 'v1', file: 'rules/rules.v1.json' },
    { version: 'v2', file: 'rules/rules.v2.json' },
  ],
}, null, 2) + '\n');

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const row = (label, m) => `| ${label} | ${pct(m.v1.meanAbsPct)} | ${pct(m.v2.meanAbsPct)} | ${pct(m.v1.meanSignedPct)} | ${pct(m.v2.meanSignedPct)} | ${Math.round(m.v1.within20 * 100)}% | ${Math.round(m.v2.within20 * 100)}% |`;

writeFileSync(join(root, 'rules', 'CHANGELOG.md'), `# Rules changelog

> All figures below come from **simulated data** (see the README). They show how the calibration loop works, not real-world accuracy.

## v2 (${DATE}), calibrated from v1

Fitted by \`scripts/calibrate.mjs\` (same code as the app's "Suggest updated rules" button) on the ${train.length} "train" records, using confirmed scope and actual hours. Every weight is pulled toward its v1 value, so it only moves as far as the data supports. Then checked on the ${holdout.length} "holdout" records, which the fit never saw.

### What changed

${changes.map((c) => `- ${c.text}`).join('\n')}

Unchanged: ${unchanged(v1, changes)}.

### Accuracy before and after

"At intake" uses only what the request email said (unknowns fall back to defaults), which is what an estimator really has. "Confirmed scope" uses the full scope known after kickoff, so it isolates the rule weights from missing information.

| Records | Mean abs. error v1 | v2 | Mean signed error v1 | v2 | Within ±20% v1 | v2 |
|---|---|---|---|---|---|---|
${row('Holdout, at intake', metrics.holdout_intake)}
${row('Holdout, confirmed scope', metrics.holdout_confirmed)}
${row('Train, at intake', metrics.train_intake)}
${row('Train, confirmed scope', metrics.train_confirmed)}

Negative signed error means underestimating. The gap between "at intake" and "confirmed scope" is the cost of starting without complete information: better weights cannot remove it, asking the client the right questions can.

### Caveat

The simulated "actual" hours come from a hidden model with the same structure as the rules plus noise, so a fit like this is expected to work well here. Real data will be messier; the loop is what carries over, not these numbers.

## v1 (${v1.created}), baseline

Starting assumptions, not fitted to any data.
`);

function unchanged(rules, cs) {
  const changed = new Set(cs.map((c) => c.key.split('.')[0]));
  const names = [];
  if (!changed.has('base')) names.push(rules.base_label);
  for (const f of rules.factors) if (!changed.has(f.id)) names.push(f.label);
  return names.length ? names.join(', ') : 'nothing';
}

console.log(`Wrote rules/rules.v2.json (${changes.length} changes), rules/index.json, rules/CHANGELOG.md`);
console.log(`Holdout mean abs. error at intake: v1 ${pct(metrics.holdout_intake.v1.meanAbsPct)} -> v2 ${pct(metrics.holdout_intake.v2.meanAbsPct)} (simulated)`);
