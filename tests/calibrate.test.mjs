import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimate, validateInputs } from '../js/engine.js';
import { entriesFromSamples } from '../js/log.js';
import { suggestRules, evaluate, splitForCalibration, usableForCalibration, describeChanges, hasNewTrainingData } from '../js/calibrate.js';

const v1 = JSON.parse(readFileSync(new URL('../rules/rules.v1.json', import.meta.url), 'utf8'));
const data = JSON.parse(readFileSync(new URL('../data/samples.json', import.meta.url), 'utf8'));
const entries = entriesFromSamples(data.records);
const { train, holdout } = splitForCalibration(entries);

test('split uses 20 train and 10 holdout sample records', () => {
  assert.equal(train.length, 20);
  assert.equal(holdout.length, 10);
  assert.ok(train.every((e) => e.split === 'train'));
});

test('entries without confirmed factors or actuals are not used to fit', () => {
  assert.equal(usableForCalibration({ actual_hours: 10, confirmed_factors: null }), false);
  assert.equal(usableForCalibration({ actual_hours: null, confirmed_factors: { a: 1 } }), false);
  assert.equal(usableForCalibration({ actual_hours: 10, confirmed_factors: { a: 1, b: null } }), false);
  assert.equal(usableForCalibration({ actual_hours: 10, confirmed_factors: { a: 1 } }), true);
});

test('suggested rules keep the structure and stay valid', () => {
  const { rules } = suggestRules(v1, train);
  assert.equal(rules.version, 'v2');
  assert.equal(rules.based_on, 'v1');
  assert.equal(rules.status, 'proposed');
  assert.deepEqual(rules.factors.map((f) => [f.id, f.kind]), v1.factors.map((f) => [f.id, f.kind]));
  assert.deepEqual(rules.calibration.trained_on, train.map((e) => e.id));
  for (const e of holdout) assert.deepEqual(validateInputs(rules, e.confirmed_factors), []);
  // Reference options stay at x1.0.
  for (const f of rules.factors.filter((x) => x.kind === 'multiplier_choice')) {
    const base = v1.factors.find((x) => x.id === f.id).options.findIndex((o) => o.multiplier === 1);
    assert.equal(f.options[base].multiplier, 1);
  }
});

test('calibration is deterministic and does not change the input rules', () => {
  const before = JSON.stringify(v1);
  const a = suggestRules(v1, train);
  const b = suggestRules(v1, train);
  assert.deepEqual(a.rules, b.rules);
  assert.equal(JSON.stringify(v1), before);
});

test('on the simulated holdout, the suggestion beats v1 (it never saw these records)', () => {
  const { rules } = suggestRules(v1, train);
  for (const basis of ['intake', 'confirmed']) {
    const before = evaluate(v1, holdout, basis);
    const after = evaluate(rules, holdout, basis);
    assert.equal(after.count, 10);
    assert.ok(after.meanAbsPct < before.meanAbsPct, `${basis}: ${after.meanAbsPct} vs ${before.meanAbsPct}`);
  }
});

test('stronger shrinkage keeps weights closer to the old version', () => {
  const loose = describeChanges(v1, suggestRules(v1, train, { lambda: 0.2 }).rules);
  const tight = describeChanges(v1, suggestRules(v1, train, { lambda: 20 }).rules);
  const size = (cs) => cs.reduce((s, c) => s + Math.abs(c.pct ?? 0), 0);
  assert.ok(size(tight) < size(loose));
});

test('too few records gives a clear error', () => {
  assert.throws(() => suggestRules(v1, train.slice(0, 3)), /Need at least \d+ completed entries/);
});

test('evaluate reports intake vs confirmed error separately', () => {
  const intake = evaluate(v1, holdout, 'intake');
  const confirmed = evaluate(v1, holdout, 'confirmed');
  assert.equal(intake.count, 10);
  assert.equal(confirmed.count, 10);
  const e = holdout[0];
  const expected = (estimate(v1, e.stated_factors).total - e.actual_hours) / e.actual_hours;
  assert.ok(Math.abs(evaluate(v1, [e]).meanSignedPct - expected) < 1e-12);
  assert.deepEqual(evaluate(v1, []), { count: 0 });
});

test('accuracy trend groups completed entries by month and scores each version', async () => {
  const { accuracyTrend } = await import('../js/calibrate.js');
  const trend = accuracyTrend([v1], entries);
  assert.deepEqual(trend.months, ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.equal(trend.holdoutFrom, '2026-10');
  assert.equal(trend.series.length, 1);
  const counted = trend.series[0].points.reduce((s, p) => s + p.count, 0);
  assert.equal(counted, 30);
  // October alone matches evaluating October's records directly.
  const oct = entries.filter((e) => e.created.startsWith('2026-10'));
  assert.equal(trend.series[0].points[4].mae, evaluate(v1, oct).meanAbsPct);
});

test('accuracy trend skips entries without actual hours', async () => {
  const { accuracyTrend } = await import('../js/calibrate.js');
  const open = entries.map((e) => ({ ...e, actual_hours: null }));
  const trend = accuracyTrend([v1], open);
  assert.deepEqual(trend.months, []);
  assert.equal(trend.holdoutFrom, null);
});

test('no refit on entries the rules were already fitted on', () => {
  const { rules: v2 } = suggestRules(v1, train);
  assert.equal(hasNewTrainingData(v1, train), true);
  assert.equal(hasNewTrainingData(v2, train), false);
  assert.equal(hasNewTrainingData(v2, [...train, { id: 'EST-001' }]), true);
  assert.equal(hasNewTrainingData(v1, []), false);
});
