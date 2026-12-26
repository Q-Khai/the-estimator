import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimate } from '../js/engine.js';
import {
  entriesFromSamples, makeEntry, nextUserId, withActual, variance, summarize,
  toCsv, fromCsv, parseCsv, mergeEntries,
} from '../js/log.js';

const rules = JSON.parse(readFileSync(new URL('../rules/rules.v1.json', import.meta.url), 'utf8'));
const data = JSON.parse(readFileSync(new URL('../data/samples.json', import.meta.url), 'utf8'));
const factorIds = rules.factors.map((f) => f.id);
const samples = entriesFromSamples(data.records);

test('sample records become log entries with actuals', () => {
  assert.equal(samples.length, 30);
  assert.ok(samples.every((e) => e.source === 'sample' && e.actual_hours > 0));
});

test('variance: positive means overestimate', () => {
  assert.deepEqual(variance({ estimate_hours: 120, actual_hours: 100 }), { hours: 20, pct: 0.2 });
  assert.deepEqual(variance({ estimate_hours: 80, actual_hours: 100 }), { hours: -20, pct: -0.2 });
  assert.equal(variance({ estimate_hours: 80, actual_hours: null }), null);
});

test('summary ignores entries without actuals', () => {
  const s = summarize([
    { estimate_hours: 120, actual_hours: 100 },
    { estimate_hours: 50, actual_hours: 100 },
    { estimate_hours: 70, actual_hours: null },
  ]);
  assert.equal(s.count, 2);
  assert.equal(s.total, 3);
  assert.ok(Math.abs(s.meanAbsPct - 0.35) < 1e-9);
  assert.ok(Math.abs(s.meanSignedPct - -0.15) < 1e-9);
  assert.equal(s.within20, 0.5);
  assert.deepEqual(summarize([]), { count: 0, total: 0 });
});

test('new user entries get sequential ids and keep the estimate', () => {
  assert.equal(nextUserId(samples), 'EST-001');
  const inputs = Object.fromEntries(factorIds.map((id) => [id, null]));
  const result = estimate(rules, inputs);
  const e = makeEntry({ entries: samples, name: '', requestText: '\n  Hello, new fund here\nmore', inputs, result, today: '2026-12-22' });
  assert.equal(e.id, 'EST-001');
  assert.equal(e.name, 'Hello, new fund here');
  assert.equal(e.estimate_hours, result.total);
  assert.equal(e.missing_at_intake.length, factorIds.length);
  assert.equal(nextUserId([...samples, e]), 'EST-002');
});

test('withActual validates and sets completion date', () => {
  const e = { estimate_hours: 50, actual_hours: null, completed: null };
  assert.deepEqual(withActual(e, '62.5', '2026-12-22'), { estimate_hours: 50, actual_hours: 62.5, completed: '2026-12-22' });
  assert.deepEqual(withActual({ ...e, actual_hours: 10, completed: 'x' }, '', 'y'), e);
  assert.throws(() => withActual(e, '-3', 'd'), /greater than 0/);
  assert.throws(() => withActual(e, 'abc', 'd'), /greater than 0/);
});

test('CSV round trip keeps every field, including multi-line request text', () => {
  const back = fromCsv(toCsv(samples, factorIds), factorIds);
  assert.equal(back.length, samples.length);
  for (let i = 0; i < samples.length; i++) {
    assert.deepEqual(back[i], samples[i], samples[i].id);
  }
});

test('CSV round trip keeps the held-out split and the status of open requests', async () => {
  const { withStatus } = await import('../js/log.js');
  const open = withStatus({ ...samples[0], id: 'OPEN-1', split: null, actual_hours: null, completed: null }, 'waiting');
  const back = fromCsv(toCsv([...samples, open], factorIds), factorIds);
  assert.equal(back.filter((e) => e.split === 'holdout').length, samples.filter((e) => e.split === 'holdout').length);
  assert.equal(back.at(-1).status, 'waiting');
  assert.throws(() => fromCsv('id,estimate_hours,split\nA,10,test\n', factorIds), /Row 2: split/);
  assert.throws(() => fromCsv('id,estimate_hours,status\nA,10,done\n', factorIds), /Row 2: status/);
});

test('CSV parser handles quotes, commas and CRLF', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, ""y""","line1\nline2"\r\n'), [['a', 'b'], ['x, "y"', 'line1\nline2']]);
  assert.throws(() => parseCsv('a,"b'), /unclosed quote/);
});

test('CSV import reports bad rows by line number', () => {
  assert.throws(() => fromCsv('name\nfoo\n', factorIds), /missing the "id" column/);
  assert.throws(() => fromCsv('id,estimate_hours\nA,abc\n', factorIds), /Row 2: estimate_hours/);
  assert.throws(() => fromCsv('id,estimate_hours,actual_hours\nA,10,-1\n', factorIds), /Row 2: actual_hours/);
  const minimal = fromCsv('id,estimate_hours\nX-1,40\n', factorIds);
  assert.equal(minimal[0].actual_hours, null);
  assert.equal(minimal[0].confirmed_factors, null);
});

test('merge replaces same id and appends new ones', () => {
  const merged = mergeEntries([{ id: 'A', v: 1 }, { id: 'B', v: 1 }], [{ id: 'B', v: 2 }, { id: 'C', v: 1 }]);
  assert.deepEqual(merged, [{ id: 'A', v: 1 }, { id: 'B', v: 2 }, { id: 'C', v: 1 }]);
});

test('status: done comes only from actual hours, otherwise the stored status', async () => {
  const { statusOf, withStatus } = await import('../js/log.js');
  assert.equal(statusOf({ actual_hours: 12 }), 'done');
  assert.equal(statusOf({ actual_hours: null }), 'estimated');
  assert.equal(statusOf({ actual_hours: null, status: 'waiting' }), 'waiting');
  assert.equal(statusOf({ actual_hours: 5, status: 'waiting' }), 'done');
  assert.equal(withStatus({ id: 'X' }, 'in_progress').status, 'in_progress');
  assert.throws(() => withStatus({ id: 'X' }, 'done'));
});

test('open sample requests are estimated from what each email states', async () => {
  const { entriesFromOpen, statusOf } = await import('../js/log.js');
  const messy = JSON.parse(readFileSync(new URL('../data/messy.json', import.meta.url), 'utf8')).records;
  const rules = JSON.parse(readFileSync(new URL('../rules/rules.v2.json', import.meta.url), 'utf8'));
  const open = entriesFromOpen(messy, rules);
  assert.equal(open.length, 5);
  for (const e of open) {
    assert.ok(e.estimate_hours > 0);
    assert.equal(e.actual_hours, null);
    assert.notEqual(statusOf(e), 'done');
    assert.equal(e.rules_version, 'v2');
  }
  // The vague email leaves most factors unknown, so most are assumptions.
  assert.ok(open.find((e) => e.id === 'MSY-01').missing_at_intake.length >= 7);
});

test('an actual 3x or more away from the estimate is flagged as a likely typo', async () => {
  const { unusualActual } = await import('../js/log.js');
  assert.equal(unusualActual(67, 2.5), 26.8);
  assert.equal(unusualActual(10, 100), 10);
  assert.equal(unusualActual(40, 30), null);
  assert.equal(unusualActual(40, 119), null);
  assert.equal(unusualActual(40, 120), 3);
  assert.equal(unusualActual(40, ''), null);
  assert.equal(unusualActual(40, -5), null);
});

test('confirming the final scope needs every factor, valid, and makes the entry usable for calibration', async () => {
  const { withConfirmed, confirmDraft } = await import('../js/log.js');
  const { usableForCalibration } = await import('../js/calibrate.js');
  const rules = JSON.parse(readFileSync(new URL('../rules/rules.v2.json', import.meta.url), 'utf8'));
  const entry = { id: 'EST-001', actual_hours: 80, stated_factors: { pages: 72, fields: null }, confirmed_factors: null };
  const draft = confirmDraft(entry, rules);
  assert.equal(draft.pages, 72);
  assert.equal(draft.fields, null);
  assert.throws(() => withConfirmed(entry, draft, rules), (e) => e.missing.includes('fields') && !e.missing.includes('pages'));
  const full = Object.fromEntries(rules.factors.map((f) => [f.id, String(f.default)]));
  assert.throws(() => withConfirmed(entry, { ...full, pages: '9999' }, rules), (e) => e.invalid?.[0].id === 'pages');
  const done = withConfirmed(entry, { ...full, pages: '72' }, rules);
  assert.equal(done.confirmed_factors.pages, 72);
  assert.equal(typeof done.confirmed_factors.integration, 'boolean');
  assert.equal(usableForCalibration(done), true);
});
