// Generates the simulated estimate log in data/samples.json.
//
// EVERYTHING THIS SCRIPT PRODUCES IS SIMULATED. No real clients, funds or
// documents are used. Codenames are invented.
//
// How the data is made (also explained in the README):
// 1. For each request, draw "true" scope factors from plausible ranges.
// 2. Write an email-style request that states most factors and leaves 0-3
//    out, the way real client emails often do.
// 3. Estimate it with rules v1, using only what the email says. Unstated
//    factors fall back to the rule defaults, as the app does.
// 4. Make the "actual" hours with a separate TRUTH MODEL (below) applied to
//    the true factors, times random noise. The truth model is deliberately
//    different from rules v1, so there is something real to learn.
//
// Calibration code must never read TRUTH_MODEL. It may only use the logged
// confirmed factors and actual hours, like a real team would.
//
// Run: node scripts/generate-samples.mjs   (output is deterministic, seed below)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { estimate, roundTo } from '../js/engine.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rules = JSON.parse(readFileSync(join(root, 'rules', 'rules.v1.json'), 'utf8'));

const SEED = 20261222;
const COUNT = 30;
const TRAIN_COUNT = 20;

// ---- Hidden truth model (simulation only) ---------------------------------
const TRUTH_MODEL = {
  base_hours: 8,
  per_unit: {
    pages: 0.5,
    fields: 0.025,
    investor_types: 3.5, // first type free, as in v1
    signers: 0.5,
    tax_forms: 2.5,
    side_letters: 3.5,
    review_rounds: 2.5,
  },
  integration: 12,
  conditional_logic: { none: 1.0, light: 1.1, moderate: 1.3, heavy: 1.7 },
  source_quality: { final_digital: 1.0, scanned: 1.25, draft: 1.4 },
  per_language: 0.35,
  noise_sigma: 0.12, // log-normal noise on the final hours
};

function truthHours(f, rand) {
  const u = TRUTH_MODEL.per_unit;
  let sum = TRUTH_MODEL.base_hours
    + f.pages * u.pages
    + f.fields * u.fields
    + Math.max(0, f.investor_types - 1) * u.investor_types
    + f.signers * u.signers
    + f.tax_forms * u.tax_forms
    + f.side_letters * u.side_letters
    + f.review_rounds * u.review_rounds
    + (f.integration ? TRUTH_MODEL.integration : 0);
  const mult = TRUTH_MODEL.conditional_logic[f.conditional_logic]
    * TRUTH_MODEL.source_quality[f.source_quality]
    * (1 + TRUTH_MODEL.per_language * f.languages);
  const noise = Math.exp(gaussian(rand) * TRUTH_MODEL.noise_sigma);
  return roundTo(sum * mult * noise, 0.5);
}

// ---- Seeded randomness -----------------------------------------------------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gaussian(rand) {
  const u = 1 - rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const rand = mulberry32(SEED);
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
function weighted(pairs) {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) { if ((r -= w) < 0) return v; }
  return pairs[pairs.length - 1][0];
}
function sample(arr, n) {
  const copy = [...arr];
  const out = [];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  return out;
}
const listText = (items) => items.length <= 1 ? items.join('')
  : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

// ---- Drawing true factors --------------------------------------------------
function drawFactors() {
  const pages = weighted([[int(12, 40), 4], [int(41, 90), 5], [int(91, 160), 3], [int(161, 260), 1]]);
  return {
    pages,
    fields: Math.min(3000, Math.round(pages * (3 + rand() * 5))),
    investor_types: weighted([[1, 2], [2, 3], [3, 4], [4, 3], [5, 2], [6, 1]]),
    signers: weighted([[1, 3], [2, 5], [3, 2], [4, 1]]),
    tax_forms: weighted([[0, 2], [1, 2], [2, 3], [3, 3], [4, 2], [6, 1]]),
    side_letters: weighted([[0, 6], [int(1, 3), 4], [int(4, 8), 2]]),
    review_rounds: weighted([[1, 2], [2, 5], [3, 3], [4, 1]]),
    integration: rand() < 0.3,
    conditional_logic: weighted([['none', 1], ['light', 3], ['moderate', 4], ['heavy', 2]]),
    source_quality: weighted([['final_digital', 6], ['scanned', 2], ['draft', 2]]),
    languages: weighted([[0, 8], [1, 2], [2, 1]]),
  };
}

// ---- Writing the request email --------------------------------------------
const CODENAMES = ['Kestrel', 'Larkspur', 'Basalt', 'Juniper', 'Marlin', 'Quarry', 'Saffron', 'Tamarack',
  'Wren', 'Halcyon', 'Ironwood', 'Lumen', 'Meridian', 'Nimbus', 'Osprey', 'Pinnacle', 'Riverstone',
  'Sable', 'Tidewater', 'Umber', 'Vantage', 'Willow', 'Yarrow', 'Zephyr', 'Alder', 'Bramble',
  'Cobalt', 'Driftwood', 'Ember', 'Fjord'];
const FUND_KINDS = ['growth equity fund', 'buyout fund', 'credit fund', 'real estate fund',
  'infrastructure fund', 'venture fund', 'secondaries fund', 'feeder fund'];
const INVESTOR_TYPES = ['individuals', 'trusts', 'corporate entities', 'IRAs', 'funds of funds',
  'ERISA plans', 'family offices', 'foundations'];
const TAX_FORMS = ['W-9', 'W-8BEN', 'W-8BEN-E', 'W-8IMY', 'a CRS self-certification', 'W-8ECI'];
const LANGUAGES = ['French', 'German', 'Japanese', 'Spanish'];

const SENTENCES = {
  pages: (v) => pick([
    `The subscription booklet runs to about ${v} pages.`,
    `Attached is the ${v}-page subscription document.`,
    `The full subscription package is ${v} pages including annexes.`,
  ]),
  fields: (v) => pick([
    `We count roughly ${v} fillable fields across the booklet.`,
    `Our team thinks there are around ${v} data points investors have to complete.`,
  ]),
  investor_types: (v) => v === 1
    ? 'All investors will subscribe as individuals.'
    : `We need separate paths for ${v} investor types: ${listText(sample(INVESTOR_TYPES, v))}.`,
  signers: (v) => v === 1
    ? 'Each subscription needs a single signature.'
    : pick([`Each subscription can need up to ${v} signatories.`, `Some investors will have ${v} people signing.`]),
  tax_forms: (v) => v === 0
    ? 'No tax forms are needed in this flow.'
    : `Investors will need to complete ${v} tax form${v > 1 ? 's' : ''} (${listText(TAX_FORMS.slice(0, v))}).`,
  side_letters: (v) => v === 0
    ? 'We are not expecting any side letters.'
    : `There ${v === 1 ? 'is 1 side letter' : `are ${v} side letters`} whose terms must be reflected.`,
  review_rounds: (v) => pick([
    `Please plan for ${v} review round${v > 1 ? 's' : ''} with our counsel.`,
    `Our legal team usually does ${v} round${v > 1 ? 's' : ''} of review.`,
  ]),
  integration: (v) => v
    ? "We'd like the completed data pushed to our fund administrator's system."
    : 'No system integration is needed; a completed PDF is fine.',
  conditional_logic: (v) => ({
    none: 'The form is linear, with no branching.',
    light: 'There is a little branching, mostly entity versus individual.',
    moderate: 'A fair number of questions depend on earlier answers.',
    heavy: 'The booklet is heavy on conditional sections: many questions only apply depending on investor type, jurisdiction and accreditation status.',
  })[v],
  source_quality: (v) => ({
    final_digital: 'The documents are final, digital PDFs.',
    scanned: 'Some of the source pages are scans of printed copies.',
    draft: 'The documents are still in draft and counsel may revise them.',
  })[v],
  languages: (v) => v === 0
    ? 'Everything is in English.'
    : `We also need the flow in ${listText(sample(LANGUAGES, v))}.`,
};

function writeEmail(codename, fundKind, factors, missing) {
  const order = ['pages', 'investor_types', 'fields', 'conditional_logic', 'signers', 'tax_forms',
    'side_letters', 'source_quality', 'languages', 'integration', 'review_rounds'];
  const body = order.filter((id) => !missing.includes(id)).map((id) => SENTENCES[id](factors[id]));
  const opener = pick([
    `Hi team, we are launching Project ${codename}, a ${fundKind}, and would like you to digitize the subscription documents.`,
    `Hello, we are preparing the subscription package for Project ${codename} (${fundKind}) and need it set up as an online flow.`,
    `Hi, could you scope the digitization of the subscription documents for Project ${codename}, our new ${fundKind}?`,
  ]);
  const closer = pick([
    'Can you tell us how long this will take?',
    'Please let us know your estimate and timeline.',
    'We would like to go live soon, so an estimate this week would help.',
  ]);
  return `${opener}\n\n${body.join(' ')}\n\n${closer}\n\nOperations team, Project ${codename} (fictional)`;
}

// ---- Build the log ---------------------------------------------------------
function isoDate(d) { return d.toISOString().slice(0, 10); }

const records = [];
let received = new Date(Date.UTC(2026, 5, 1)); // 1 Jun 2026
for (let i = 0; i < COUNT; i++) {
  const factors = drawFactors();
  const missingCount = weighted([[0, 3], [1, 4], [2, 3], [3, 1]]);
  const missing = sample(Object.keys(factors), missingCount);
  const codename = CODENAMES[i];
  const requestText = writeEmail(codename, pick(FUND_KINDS), factors, missing);

  const stated = Object.fromEntries(Object.entries(factors).map(([k, v]) => [k, missing.includes(k) ? null : v]));
  const est = estimate(rules, stated);
  if (!est.ok) throw new Error(`Sample ${i + 1} failed validation: ${JSON.stringify(est.errors)}`);

  const actual = truthHours(factors, rand);
  received = new Date(received.getTime() + int(4, 8) * 86400000);
  const completed = new Date(received.getTime() + int(10, 30) * 86400000);

  records.push({
    id: `REQ-${String(i + 1).padStart(3, '0')}`,
    codename: `Project ${codename}`,
    received: isoDate(received),
    completed: isoDate(completed),
    split: i < TRAIN_COUNT ? 'train' : 'holdout',
    request_text: requestText,
    missing_at_intake: missing,
    stated_factors: stated,
    confirmed_factors: factors,
    estimate: { rules_version: rules.version, hours: est.total },
    actual_hours: actual,
  });
}

const out = {
  simulated: true,
  disclaimer: 'SIMULATED DATA. Invented requests, codenames and hours for demonstration only. Not real clients, funds or measurements.',
  generator: 'scripts/generate-samples.mjs',
  seed: SEED,
  split_rule: `First ${TRAIN_COUNT} records by date are "train" (used for calibration); the last ${COUNT - TRAIN_COUNT} are "holdout" (only used to check the result).`,
  records,
};

mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(join(root, 'data', 'samples.json'), JSON.stringify(out, null, 2) + '\n');

// Summary for the person running the script.
const err = records.map((r) => (r.estimate.hours - r.actual_hours) / r.actual_hours);
const mape = (xs) => (xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length * 100).toFixed(1);
const bias = (xs) => (xs.reduce((s, x) => s + x, 0) / xs.length * 100).toFixed(1);
console.log(`Wrote ${records.length} simulated records to data/samples.json`);
console.log(`Rules v1 on all records: mean abs error ${mape(err)}%, mean signed error ${bias(err)}% (negative = underestimate)`);
console.log(`Hours range: actual ${Math.min(...records.map((r) => r.actual_hours))}-${Math.max(...records.map((r) => r.actual_hours))}h`);
