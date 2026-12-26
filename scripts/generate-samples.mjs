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
import { QUESTIONS } from '../js/questions.js';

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
// The emails read like a fund manager's operations team asking a digitization team to
// build its subscription documents as an online flow: fund strategy and structure,
// investor paths with their own AML/KYC checklists, tax forms, side letters, signers,
// and where the approved data should go. All names are invented.
//
// Calls to the main random stream (pick/sample below) are kept in the same order and
// number as the first version of this script, so the factors and hours do not change
// when the wording does. Extra variety (structure, timing, sign-off, data destination)
// comes from a separate stream per record.
const CODENAMES = ['Kestrel', 'Larkspur', 'Basalt', 'Juniper', 'Marlin', 'Quarry', 'Saffron', 'Tamarack',
  'Wren', 'Halcyon', 'Ironwood', 'Lumen', 'Meridian', 'Nimbus', 'Osprey', 'Pinnacle', 'Riverstone',
  'Sable', 'Tidewater', 'Umber', 'Vantage', 'Willow', 'Yarrow', 'Zephyr', 'Alder', 'Bramble',
  'Cobalt', 'Driftwood', 'Ember', 'Fjord'];
const FUND_KINDS = ['private equity buyout fund', 'growth equity fund', 'private credit fund', 'real estate fund',
  'infrastructure fund', 'venture capital fund', 'secondaries fund', 'hedge fund'];
const INVESTOR_TYPES = ['individuals', 'trusts', 'corporate entities', 'IRAs', 'funds of funds',
  'ERISA plans', 'family offices', 'endowments and foundations'];
const TAX_FORMS = ['W-9', 'W-8BEN', 'W-8BEN-E', 'W-8IMY', 'a CRS self-certification', 'W-8ECI'];
const LANGUAGES = ['French', 'German', 'Japanese', 'Spanish'];
const DESTINATIONS = ["our fund administrator's investor register", 'our CRM', 'our fund accounting system', 'our investor data warehouse'];

function contextRandom(i) {
  const r = mulberry32((SEED ^ ((i + 1) * 7919)) >>> 0);
  return { r, pick: (arr) => arr[Math.floor(r() * arr.length)] };
}

function sentencesFor(ctx, info) {
  return {
    pages: (v) => pick([
      `The subscription booklet runs to about ${v} pages.`,
      `Attached is the ${v}-page subscription document, including the investor questionnaire.`,
      `The full subscription package is ${v} pages including annexes.`,
    ]),
    fields: (v) => pick([
      `We count roughly ${v} fillable fields across the booklet.`,
      `Our team thinks there are around ${v} data points investors have to complete.`,
    ]),
    investor_types: (v) => v === 1
      ? 'All investors will subscribe as individuals.'
      : `We need separate investor paths for ${v} types: ${listText(sample(INVESTOR_TYPES, v))}, each with its own AML/KYC checklist.`,
    signers: (v) => v === 1
      ? 'Each subscription needs a single signature.'
      : pick([`Each subscription can need up to ${v} signatories.`, `Some investors will have ${v} people signing, for example joint investors or an authorized signatory.`]),
    tax_forms: (v) => v === 0
      ? 'No tax forms are needed in this flow.'
      : `Investors will need to complete ${v} tax form${v > 1 ? 's' : ''} (${listText(TAX_FORMS.slice(0, v))}).`,
    side_letters: (v) => v === 0
      ? 'We are not expecting any side letters.'
      : `There ${v === 1 ? 'is 1 side letter' : `are ${v} side letters`} whose terms must be reflected for the investors they cover.`,
    review_rounds: (v) => pick([
      `Please plan for ${v} review round${v > 1 ? 's' : ''} with our counsel and IR team.`,
      `Our legal team usually does ${v} round${v > 1 ? 's' : ''} of review before we go live.`,
    ]),
    integration: (v) => {
      if (!v) return ctx.pick(['No integration is needed; a completed, signed PDF is enough for us.',
        'No system integration is needed; a completed PDF is fine.']);
      info.destination = ctx.pick(DESTINATIONS);
      return `Once a subscription is approved, the data should sync to ${info.destination}.`;
    },
    conditional_logic: (v) => ({
      none: 'The form is linear, with no branching.',
      light: 'There is a little branching, mostly entity versus individual.',
      moderate: 'A fair number of questions depend on earlier answers.',
      heavy: 'The booklet is heavy on conditional sections: many questions only apply depending on investor type, jurisdiction and accredited investor or qualified purchaser status.',
    })[v],
    source_quality: (v) => ({
      final_digital: 'The documents are final, digital PDFs.',
      scanned: 'Some of the source pages are scans of printed copies.',
      draft: 'The documents are still in draft and counsel may revise them before launch.',
    })[v],
    languages: (v) => {
      if (v === 0) return 'Everything is in English.';
      info.languages = sample(LANGUAGES, v);
      return `Some investors need the flow in ${listText(info.languages)}.`;
    },
  };
}

function structureSentence(ctx, fundKind) {
  if (fundKind === 'hedge fund') return 'It is an open-ended fund with monthly subscriptions, so returning investors will use the flow again.';
  return ctx.pick([
    'The fund has a main vehicle and a parallel vehicle; both use the same booklet.',
    'It is a closed-end fund with a first close and up to two further closes.',
    'Some investors will come in through a feeder vehicle that uses the same booklet.',
    'Returning investors from our previous fund will subscribe again, so their data should carry over where possible.',
  ]) + ' ' + ctx.pick([
    'We are targeting a first close in about ten weeks.',
    'Our first close is planned for next quarter.',
    'The data room opens next month and we want subscriptions to open soon after.',
  ]);
}

function writeEmail(i, codename, fundKind, factors, missing) {
  const ctx = contextRandom(i);
  const info = {};
  const SENTENCES = sentencesFor(ctx, info);
  const order = ['pages', 'investor_types', 'fields', 'conditional_logic', 'signers', 'tax_forms',
    'side_letters', 'source_quality', 'languages', 'integration', 'review_rounds'];
  const evidence = {};
  const body = order.filter((id) => !missing.includes(id)).map((id) => (evidence[id] = SENTENCES[id](factors[id])));
  const opener = pick([
    `Hi team, we are opening subscriptions for Project ${codename}, our new ${fundKind}, and would like the subscription documents digitized.`,
    `Hello, we are preparing investor onboarding for Project ${codename} (${fundKind}) and need the subscription booklet built as a guided online flow.`,
    `Hi, could you scope the digitization of the subscription documents for Project ${codename}, our new ${fundKind}?`,
  ]);
  const closer = pick([
    'Can you tell us how long the build will take?',
    'Please let us know your estimate and the timeline to go live.',
    'We would like investors in the flow soon, so an estimate this week would help.',
  ]);
  const team = ctx.pick(['Fund operations', 'Investor relations', 'Capital markets team']);
  const text = `${opener} ${structureSentence(ctx, fundKind)}\n\n${body.join(' ')}\n\n${closer}\n\n${team}, Project ${codename} (fictional)`;
  return { text, evidence, info };
}

// ---- Pre-generated readings for the samples ---------------------------------
// The same output format as the in-app AI reader: each stated factor quotes the
// sentence that states it; each factor the email leaves out stays empty and becomes
// a question for the client.
const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
function summaryFor(codename, fundKind, stated, info) {
  const pages = stated.pages ? `${stated.pages}-page subscription booklet` : 'subscription documents';
  const extras = [];
  if (stated.investor_types > 1) extras.push(`${NUMBER_WORDS[stated.investor_types] || stated.investor_types} investor paths`);
  if (stated.side_letters > 0) extras.push(`${NUMBER_WORDS[stated.side_letters] || stated.side_letters} side letter${stated.side_letters > 1 ? 's' : ''}`);
  if (info.languages) extras.push(info.languages.length > 1 ? `${listText(info.languages)} versions` : `a ${info.languages[0]} version`);
  if (stated.integration === true) extras.push(`data synced to ${info.destination.replace(/^our /, 'its ')}`);
  const tail = extras.length ? `, with ${listText(extras)}` : '';
  const draft = stated.source_quality === 'draft' ? ' The documents are still drafts.' : '';
  const article = /^[aeiou]/i.test(fundKind) ? "an" : "a";
  return `Project ${codename}, ${article} ${fundKind}, wants its ${pages} digitized as an online flow${tail}.${draft}`;
}

function readingFor(codename, fundKind, stated, written) {
  const factors = {};
  const questions = [];
  for (const id of Object.keys(stated)) {
    if (stated[id] === null) {
      factors[id] = { value: null, evidence: null };
      questions.push({ factor: id, question: QUESTIONS[id] });
    } else {
      factors[id] = { value: stated[id], evidence: written.evidence[id] };
    }
  }
  return { summary: summaryFor(codename, fundKind, stated, written.info), factors, questions };
}

// ---- Build the log ---------------------------------------------------------
function isoDate(d) { return d.toISOString().slice(0, 10); }

const records = [];
const readings = {};
let received = new Date(Date.UTC(2026, 5, 1)); // 1 Jun 2026
for (let i = 0; i < COUNT; i++) {
  const factors = drawFactors();
  const missingCount = weighted([[0, 3], [1, 4], [2, 3], [3, 1]]);
  const missing = sample(Object.keys(factors), missingCount);
  const codename = CODENAMES[i];
  const fundKind = pick(FUND_KINDS);
  const written = writeEmail(i, codename, fundKind, factors, missing);
  const requestText = written.text;

  const stated = Object.fromEntries(Object.entries(factors).map(([k, v]) => [k, missing.includes(k) ? null : v]));
  const est = estimate(rules, stated);
  if (!est.ok) throw new Error(`Sample ${i + 1} failed validation: ${JSON.stringify(est.errors)}`);

  const actual = truthHours(factors, rand);
  received = new Date(received.getTime() + int(4, 8) * 86400000);
  const completed = new Date(received.getTime() + int(10, 30) * 86400000);

  const id = `REQ-${String(i + 1).padStart(3, '0')}`;
  readings[id] = readingFor(codename, fundKind, stated, written);
  records.push({
    id,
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

// Readings: replace the sample entries and keep the hand-written ones (messy emails).
const readingsPath = join(root, 'data', 'readings.json');
const readingsFile = JSON.parse(readFileSync(readingsPath, 'utf8'));
const kept = Object.fromEntries(Object.entries(readingsFile.readings).filter(([k]) => !k.startsWith('REQ-')));
readingsFile.source = 'Pre-generated by Claude (Claude Code, during development) in the same output format as the in-app AI reader (readingSchema in js/ai-reader.js). The readings of the 30 template samples are written by scripts/generate-samples.mjs together with the emails: each quote is the sentence that states the factor, so they match by construction. The five messy emails were read from the text alone. Not produced by the app calling the API, so the live reader can differ.';
readingsFile.readings = { ...readings, ...kept };
writeFileSync(readingsPath, JSON.stringify(readingsFile, null, 2) + '\n');

// Summary for the person running the script.
const err = records.map((r) => (r.estimate.hours - r.actual_hours) / r.actual_hours);
const mape = (xs) => (xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length * 100).toFixed(1);
const bias = (xs) => (xs.reduce((s, x) => s + x, 0) / xs.length * 100).toFixed(1);
console.log(`Wrote ${records.length} simulated records to data/samples.json`);
console.log(`Rules v1 on all records: mean abs error ${mape(err)}%, mean signed error ${bias(err)}% (negative = underestimate)`);
console.log(`Hours range: actual ${Math.min(...records.map((r) => r.actual_hours))}-${Math.max(...records.map((r) => r.actual_hours))}h`);
