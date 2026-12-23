import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DICT, FACTORS_VI, t, getLang } from '../js/i18n.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('English is the default language', () => {
  assert.equal(getLang(), 'en');
});

test('English and Vietnamese have the same keys', () => {
  assert.deepEqual(Object.keys(DICT.vi).sort(), Object.keys(DICT.en).sort());
});

test('every key used in the page and the scripts exists', () => {
  const html = read('../index.html');
  const used = new Set();
  for (const m of html.matchAll(/data-i18n(?:-html|-placeholder|-title)?="([^"]+)"/g)) used.add(m[1]);
  for (const file of readdirSync(new URL('../js/', import.meta.url))) {
    const src = read(`../js/${file}`);
    for (const m of src.matchAll(/\bt\(\s*'([a-z]+\.[A-Za-z.]+|yes|no)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/'((?:ai|est|log|cal|err|rules|req|f)\.[A-Za-z]+)'/g)) used.add(m[1]);
  }
  assert.ok(used.size > 100, `found ${used.size} keys`);
  for (const key of used) assert.ok(key in DICT.en, `missing key ${key}`);
});

test('placeholders match between languages', () => {
  const names = (s) => (typeof s === 'string' ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() : null);
  for (const key of Object.keys(DICT.en)) {
    const en = names(DICT.en[key]);
    const vi = names(DICT.vi[key]);
    if (en && vi && DICT.en[key] !== '' && DICT.vi[key] !== '') assert.deepEqual(vi, en, key);
  }
});

test('every factor and option in every rules version has Vietnamese text', () => {
  const index = JSON.parse(read('../rules/index.json'));
  for (const v of index.versions) {
    const rules = JSON.parse(read(`../${v.file}`));
    for (const f of rules.factors) {
      assert.ok(FACTORS_VI[f.id]?.label && FACTORS_VI[f.id]?.help, f.id);
      if (f.unit) assert.ok(FACTORS_VI[f.id].unit, `${f.id} unit`);
      for (const o of f.options || []) assert.ok(FACTORS_VI[f.id].options?.[o.value], `${f.id}.${o.value}`);
    }
  }
});

test('t fills placeholders and plural functions', () => {
  assert.equal(t('err.range', { label: 'Pages', min: 1, max: 400 }), 'Pages must be between 1 and 400.');
  assert.equal(t('err.range', { label: 'Trang', min: 1, max: 400 }, 'vi'), 'Trang phải nằm trong khoảng 1 đến 400.');
  assert.equal(t('log.items', { n: 1 }), '1 item');
  assert.equal(t('log.items', { n: 3 }), '3 items');
  assert.equal(t('log.items', { n: 3 }, 'vi'), '3 mục');
  assert.equal(t('no.such.key'), 'no.such.key');
});
