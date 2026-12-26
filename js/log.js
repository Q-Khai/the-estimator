// Estimate log: pure functions, no DOM, so they run in the browser and in Node tests.
//
// An entry records what was estimated at intake and, once the work is done,
// how long it really took. Comparing the two is what lets the rules improve.

import { estimate, validateInputs } from './engine.js';

// Where a request stands. "done" is reached by recording actual hours, never set by hand.
export const STATUSES = ['estimated', 'waiting', 'in_progress', 'done'];

/** Status of an entry: done once it has actual hours, otherwise the stored status. */
export function statusOf(entry) {
  if (entry.actual_hours > 0) return 'done';
  return ['estimated', 'waiting', 'in_progress'].includes(entry.status) ? entry.status : 'estimated';
}

/** Move an open entry to another status. Returns a new entry. */
export function withStatus(entry, status) {
  if (!['estimated', 'waiting', 'in_progress'].includes(status)) {
    throw new Error('Status must be estimated, waiting or in_progress. Done is set by entering actual hours.');
  }
  return { ...entry, status };
}

// Simulated requests still in flight, so the pipeline is not empty on first open.
// They reuse the messy sample emails; their factors are what each email states.
export const OPEN_PLAN = {
  'MSY-01': { status: 'waiting', created: '2026-12-14' },
  'MSY-02': { status: 'waiting', created: '2026-12-16' },
  'MSY-03': { status: 'estimated', created: '2026-12-21' },
  'MSY-04': { status: 'in_progress', created: '2026-12-10' },
  'MSY-05': { status: 'estimated', created: '2026-12-22' },
};

/** Turn the messy sample emails into open log entries, estimated with the given rules. */
export function entriesFromOpen(records, rules, plan = OPEN_PLAN) {
  return records.filter((r) => plan[r.id]).map((r) => {
    const result = estimate(rules, r.expected);
    return {
      id: r.id,
      name: r.codename,
      source: 'sample',
      split: null,
      status: plan[r.id].status,
      created: plan[r.id].created,
      request_text: r.request_text,
      stated_factors: { ...r.expected },
      confirmed_factors: null,
      missing_at_intake: result.ok ? result.assumptions.map((a) => a.id) : [],
      rules_version: rules.version,
      estimate_hours: result.ok ? result.total : null,
      actual_hours: null,
      completed: null,
    };
  });
}

export const CSV_BASE_COLUMNS = ['id', 'name', 'source', 'split', 'status', 'created', 'rules_version', 'estimate_hours',
  'actual_hours', 'completed', 'missing_at_intake', 'request_text'];
const SPLITS = ['train', 'holdout'];
const OPEN_STATUSES = ['estimated', 'waiting', 'in_progress'];

/** Turn the simulated sample records into log entries. */
export function entriesFromSamples(records) {
  return records.map((r) => ({
    id: r.id,
    name: r.codename,
    source: 'sample',
    split: r.split,
    created: r.received,
    request_text: r.request_text,
    stated_factors: { ...r.stated_factors },
    confirmed_factors: { ...r.confirmed_factors },
    missing_at_intake: [...r.missing_at_intake],
    rules_version: r.estimate.rules_version,
    estimate_hours: r.estimate.hours,
    actual_hours: r.actual_hours,
    completed: r.completed,
  }));
}

/** Next free id for a user entry: EST-001, EST-002, ... */
export function nextUserId(entries) {
  const max = entries
    .map((e) => /^EST-(\d+)$/.exec(e.id))
    .filter(Boolean)
    .reduce((m, match) => Math.max(m, Number(match[1])), 0);
  return `EST-${String(max + 1).padStart(3, '0')}`;
}

/** Build a new entry from an estimate made in the app. */
export function makeEntry({ entries, name, requestText, inputs, result, today }) {
  const id = nextUserId(entries);
  return {
    id,
    name: (name || '').trim() || firstLine(requestText) || `Request ${id}`,
    source: 'user',
    split: null,
    created: today,
    request_text: requestText || '',
    stated_factors: { ...inputs },
    confirmed_factors: null,
    missing_at_intake: result.assumptions.map((a) => a.id),
    rules_version: result.rulesVersion,
    estimate_hours: result.total,
    actual_hours: null,
    completed: null,
    status: 'estimated',
  };
}

function firstLine(text) {
  const line = String(text || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  return line.length > 60 ? `${line.slice(0, 57)}...` : line;
}

/**
 * Record actual hours. Returns a new entry; null or '' clears the actual.
 * Throws on anything that is not a positive number.
 */
export function withActual(entry, value, today) {
  if (value === null || value === '') return { ...entry, actual_hours: null, completed: null };
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error('Actual hours must be a number greater than 0.');
  return { ...entry, actual_hours: n, completed: entry.completed || today };
}

/**
 * How many times apart an actual and its estimate are, when that looks like a typing mistake
 * (3x or more either way). Returns the ratio, rounded to one decimal, or null if it looks plausible.
 */
export const UNUSUAL_RATIO = 3;
export function unusualActual(estimateHours, value) {
  const n = Number(value);
  if (!(estimateHours > 0) || !Number.isFinite(n) || n <= 0) return null;
  const ratio = Math.max(n / estimateHours, estimateHours / n);
  return ratio >= UNUSUAL_RATIO ? Math.round(ratio * 10) / 10 : null;
}

/**
 * Record the scope as it turned out once the work is done (the "confirmed" factors).
 * Every factor needs a valid value: calibration fits weights on confirmed scope against actual hours.
 * raw: { [factorId]: string | number | boolean } as read from a form. Throws an Error with
 * .missing (factor ids with no value) or .invalid (validation errors). Returns a new entry.
 */
export function withConfirmed(entry, raw, rules) {
  const values = {};
  const missing = [];
  for (const f of rules.factors) {
    const v = raw[f.id];
    if (v === null || v === undefined || v === '') { missing.push(f.id); continue; }
    if (f.kind === 'per_unit' || f.kind === 'multiplier_per_unit') values[f.id] = Number(v);
    else if (f.kind === 'flat_if_true') values[f.id] = v === true || v === 'true';
    else values[f.id] = v;
  }
  if (missing.length) {
    const err = new Error(`Confirm every factor before saving (missing: ${missing.join(', ')}).`);
    err.missing = missing;
    throw err;
  }
  const invalid = validateInputs(rules, values);
  if (invalid.length) {
    const err = new Error(invalid.map((e) => e.message).join(' '));
    err.invalid = invalid;
    throw err;
  }
  return { ...entry, confirmed_factors: values };
}

/** Starting values for the confirm-scope form: what was confirmed, else what the request stated. */
export function confirmDraft(entry, rules) {
  const from = entry.confirmed_factors || entry.stated_factors || {};
  return Object.fromEntries(rules.factors.map((f) => [f.id, from[f.id] ?? null]));
}

/** Error of one entry, or null if no actual yet. Positive pct = overestimate. */
export function variance(entry) {
  if (entry.actual_hours == null) return null;
  const diff = entry.estimate_hours - entry.actual_hours;
  return { hours: diff, pct: diff / entry.actual_hours };
}

/** Accuracy over the entries that have actuals. */
export function summarize(entries) {
  const done = entries.map(variance).filter(Boolean);
  if (done.length === 0) return { count: 0, total: entries.length };
  const pcts = done.map((v) => v.pct);
  return {
    count: done.length,
    total: entries.length,
    meanAbsPct: pcts.reduce((s, p) => s + Math.abs(p), 0) / pcts.length,
    meanSignedPct: pcts.reduce((s, p) => s + p, 0) / pcts.length,
    within20: pcts.filter((p) => Math.abs(p) <= 0.2).length / pcts.length,
  };
}

// ---- CSV ------------------------------------------------------------------

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Parse CSV text (RFC 4180 style: quoted cells may hold commas, quotes, newlines). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('The CSV has an unclosed quote.');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

/** Export entries to CSV. Factor values get stated_<id> and confirmed_<id> columns. */
export function toCsv(entries, factorIds) {
  const header = [...CSV_BASE_COLUMNS, ...factorIds.map((id) => `stated_${id}`), ...factorIds.map((id) => `confirmed_${id}`)];
  const lines = [header.join(',')];
  for (const e of entries) {
    const cells = [e.id, e.name, e.source, e.split, e.status, e.created, e.rules_version, e.estimate_hours, e.actual_hours,
      e.completed, e.missing_at_intake.join(';'), e.request_text,
      ...factorIds.map((id) => e.stated_factors?.[id]),
      ...factorIds.map((id) => e.confirmed_factors?.[id])];
    lines.push(cells.map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

function parseFactorValue(raw) {
  if (raw === '') return null;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
}

/** Import entries from CSV made by toCsv. Throws with a row number on bad data. */
export function fromCsv(text, factorIds) {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error('The CSV file is empty.');
  const header = rows[0].map((h) => h.trim());
  for (const col of ['id', 'estimate_hours']) {
    if (!header.includes(col)) throw new Error(`The CSV is missing the "${col}" column.`);
  }
  const at = (row, col) => { const i = header.indexOf(col); return i === -1 ? '' : (row[i] ?? ''); };

  return rows.slice(1).map((row, idx) => {
    const line = idx + 2;
    const id = at(row, 'id').trim();
    if (!id) throw new Error(`Row ${line}: id is empty.`);
    const est = Number(at(row, 'estimate_hours'));
    if (!Number.isFinite(est) || est <= 0) throw new Error(`Row ${line}: estimate_hours must be a number greater than 0.`);
    const actualRaw = at(row, 'actual_hours').trim();
    const actual = actualRaw === '' ? null : Number(actualRaw);
    if (actual !== null && (!Number.isFinite(actual) || actual <= 0)) {
      throw new Error(`Row ${line}: actual_hours must be empty or a number greater than 0.`);
    }
    const factors = (prefix) => {
      if (!factorIds.some((f) => header.includes(`${prefix}_${f}`))) return null;
      return Object.fromEntries(factorIds.map((f) => [f, parseFactorValue(at(row, `${prefix}_${f}`).trim())]));
    };
    const split = at(row, 'split').trim();
    if (split && !SPLITS.includes(split)) throw new Error(`Row ${line}: split must be empty, train or holdout.`);
    const status = at(row, 'status').trim();
    if (status && !OPEN_STATUSES.includes(status)) throw new Error(`Row ${line}: status must be empty, estimated, waiting or in_progress.`);
    const confirmed = factors('confirmed');
    const source = at(row, 'source').trim() || 'user';
    return {
      id,
      name: at(row, 'name') || id,
      source,
      split: split || null,
      ...(status ? { status } : {}),
      created: at(row, 'created').trim() || null,
      request_text: at(row, 'request_text'),
      stated_factors: factors('stated') || {},
      confirmed_factors: confirmed && Object.values(confirmed).every((v) => v === null) ? null : confirmed,
      missing_at_intake: at(row, 'missing_at_intake').split(';').map((s) => s.trim()).filter(Boolean),
      rules_version: at(row, 'rules_version').trim() || 'unknown',
      estimate_hours: est,
      actual_hours: actual,
      completed: at(row, 'completed').trim() || null,
    };
  });
}

/** Add imported entries: same id replaces, new id is appended. */
export function mergeEntries(existing, incoming) {
  const byId = new Map(existing.map((e) => [e.id, e]));
  for (const e of incoming) byId.set(e.id, e);
  return [...byId.values()];
}
