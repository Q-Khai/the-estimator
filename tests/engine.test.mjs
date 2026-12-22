import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimate, validateInputs, roundTo } from '../js/engine.js';

const rules = JSON.parse(readFileSync(new URL('../rules/rules.v1.json', import.meta.url), 'utf8'));

const fullInputs = {
  pages: 40,
  fields: 250,
  investor_types: 3,
  signers: 2,
  tax_forms: 2,
  side_letters: 0,
  review_rounds: 2,
  integration: false,
  conditional_logic: 'moderate',
  source_quality: 'final_digital',
  languages: 0,
};

test('all defaults: every factor is reported as an assumption', () => {
  const r = estimate(rules, {});
  assert.equal(r.ok, true);
  assert.equal(r.assumptions.length, rules.factors.length);
});

test('known inputs give the hand-computed total', () => {
  // 6 + 16 + 7.5 + 6 + 1.5 + 4 + 0 + 4 + 0 = 45; x1.25 = 56.25 -> 56.5 (0.5h rounding)
  const r = estimate(rules, fullInputs);
  assert.equal(r.ok, true);
  assert.equal(r.subtotal, 45);
  assert.equal(r.combinedMultiplier, 1.25);
  assert.equal(r.total, 56.5);
  assert.equal(r.assumptions.length, 0);
});

test('same inputs always give the same estimate', () => {
  assert.deepEqual(estimate(rules, fullInputs), estimate(rules, { ...fullInputs }));
});

test('free units are not billed', () => {
  const r = estimate(rules, { ...fullInputs, investor_types: 1 });
  assert.equal(r.lines.find((l) => l.id === 'investor_types').hours, 0);
});

test('multipliers stack: heavy logic, draft source, one extra language', () => {
  const r = estimate(rules, {
    ...fullInputs,
    conditional_logic: 'heavy',
    source_quality: 'draft',
    languages: 1,
  });
  // 45 x 1.5 x 1.3 x 1.3 = 114.075 -> 114
  assert.equal(r.total, 114);
});

test('integration adds flat hours; string booleans are accepted', () => {
  const r = estimate(rules, { ...fullInputs, integration: 'true' });
  assert.equal(r.subtotal, 53);
});

test('unknown inputs use defaults and are listed', () => {
  const r = estimate(rules, { ...fullInputs, pages: null, source_quality: '' });
  assert.deepEqual(r.assumptions.map((a) => a.id), ['pages', 'source_quality']);
  assert.equal(r.lines.find((l) => l.id === 'pages').assumed, true);
});

test('invalid inputs are rejected with messages', () => {
  const errors = validateInputs(rules, { pages: -1, fields: 2.5, conditional_logic: 'extreme', integration: 'maybe' });
  assert.deepEqual(errors.map((e) => e.id).sort(), ['conditional_logic', 'fields', 'integration', 'pages']);
  assert.equal(estimate(rules, { pages: 'abc' }).ok, false);
});

test('roundTo rounds to the nearest step', () => {
  assert.equal(roundTo(56.25, 0.5), 56.5);
  assert.equal(roundTo(56.2, 0.5), 56);
  assert.equal(roundTo(3.3, 0), 3.3);
});
