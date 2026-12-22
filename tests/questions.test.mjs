import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimate } from '../js/engine.js';
import { QUESTIONS, questionsFor, questionsEmail } from '../js/questions.js';

const rules = JSON.parse(readFileSync(new URL('../rules/rules.v1.json', import.meta.url), 'utf8'));

test('every factor has a client question', () => {
  for (const f of rules.factors) assert.ok(QUESTIONS[f.id], f.id);
});

test('one question per assumption, in order', () => {
  const inputs = Object.fromEntries(rules.factors.map((f) => [f.id, f.default]));
  inputs.pages = null;
  inputs.integration = null;
  const r = estimate(rules, inputs);
  const qs = questionsFor(r.assumptions);
  assert.deepEqual(qs.map((q) => q.id), ['pages', 'integration']);
  const email = questionsEmail(qs, r.total);
  assert.match(email, new RegExp(`estimate is ${r.total} hours`));
  assert.match(email, /1\. How many pages/);
  assert.match(email, /2\. Does the completed data/);
});

test('no assumptions, no questions', () => {
  assert.deepEqual(questionsFor([]), []);
  assert.equal(questionsEmail([], 10), '');
});
