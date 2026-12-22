import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimate, validateInputs } from '../js/engine.js';

const rules = JSON.parse(readFileSync(new URL('../rules/rules.v1.json', import.meta.url), 'utf8'));
const data = JSON.parse(readFileSync(new URL('../data/samples.json', import.meta.url), 'utf8'));

test('sample data is labeled simulated', () => {
  assert.equal(data.simulated, true);
  assert.match(data.disclaimer, /SIMULATED/);
  for (const r of data.records) assert.match(r.request_text, /\(fictional\)/);
});

test('30 records, split 20 train then 10 holdout in date order', () => {
  assert.equal(data.records.length, 30);
  assert.deepEqual(data.records.map((r) => r.split),
    [...Array(20).fill('train'), ...Array(10).fill('holdout')]);
  const dates = data.records.map((r) => r.received);
  assert.deepEqual(dates, [...dates].sort());
  for (const r of data.records) assert.ok(r.completed > r.received, r.id);
});

test('confirmed factors are valid inputs for the rules', () => {
  for (const r of data.records) {
    assert.deepEqual(validateInputs(rules, r.confirmed_factors), [], r.id);
    for (const id of rules.factors.map((f) => f.id)) assert.notEqual(r.confirmed_factors[id], null, `${r.id} ${id}`);
  }
});

test('stated factors are null exactly where info was missing at intake', () => {
  for (const r of data.records) {
    for (const id of rules.factors.map((f) => f.id)) {
      assert.equal(r.stated_factors[id] === null, r.missing_at_intake.includes(id), `${r.id} ${id}`);
    }
  }
});

test('logged v1 estimates match the engine', () => {
  for (const r of data.records) {
    const est = estimate(rules, r.stated_factors);
    assert.equal(est.total, r.estimate.hours, r.id);
    assert.deepEqual(est.assumptions.map((a) => a.id).sort(), [...r.missing_at_intake].sort(), r.id);
  }
});

test('actual hours are positive and on the half-hour', () => {
  for (const r of data.records) {
    assert.ok(r.actual_hours > 0, r.id);
    assert.equal(r.actual_hours * 2, Math.round(r.actual_hours * 2), r.id);
  }
});
