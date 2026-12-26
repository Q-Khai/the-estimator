// Calibration: suggest updated rule weights from completed log entries.
//
// Pure functions, no DOM. Used by the app ("Suggest updated rules") and by
// scripts/calibrate.mjs, so both give the same result for the same data.
//
// Method (kept simple so a reviewer can follow it):
// - The rule structure stays the same: (base + additive lines) x multipliers.
//   Only the numbers change.
// - It fits on CONFIRMED factors (what the project turned out to involve) and
//   actual hours, because a rule weight should describe the work, not the
//   quality of the intake email.
// - Errors are measured in relative terms (10% off on a 40h job counts the same
//   as 10% off on a 400h job).
// - Every weight is pulled toward its current value (ridge shrinkage). With few
//   records, a weight only moves as far as the data clearly supports.
// - Additive weights and multipliers are fitted in turns until they settle.

import { estimate } from './engine.js';

const DEFAULTS = { lambda: 1, shrinkRecords: 2, iterations: 25 };

const clone = (o) => JSON.parse(JSON.stringify(o));
const isAdditive = (f) => f.kind === 'per_unit' || f.kind === 'flat_if_true';

/** Records that can be used to fit: have actual hours and confirmed factors. */
export function usableForCalibration(entry) {
  return Boolean(entry.actual_hours > 0 && entry.confirmed_factors
    && Object.values(entry.confirmed_factors).every((v) => v !== null && v !== undefined));
}

// ---- Reading and writing the numbers in a rules object ---------------------

function additiveParams(rules) {
  const params = [{ key: 'base', get: (r) => r.base_hours, set: (r, v) => { r.base_hours = v; }, label: rules.base_label, step: 0.5 }];
  rules.factors.forEach((f, i) => {
    if (f.kind === 'per_unit') {
      params.push({
        key: f.id, label: f.label, unitLabel: `h per ${f.unit}`,
        get: (r) => r.factors[i].hours_per_unit, set: (r, v) => { r.factors[i].hours_per_unit = v; },
        step: f.hours_per_unit < 0.1 ? 0.001 : 0.05,
      });
    } else if (f.kind === 'flat_if_true') {
      params.push({
        key: f.id, label: f.label, unitLabel: 'h if yes',
        get: (r) => r.factors[i].hours, set: (r, v) => { r.factors[i].hours = v; }, step: 0.5,
      });
    }
  });
  return params;
}

function featureVector(rules, factors) {
  const x = [1];
  for (const f of rules.factors) {
    const v = factors[f.id];
    if (f.kind === 'per_unit') x.push(Math.max(0, Number(v) - (f.free_units || 0)));
    else if (f.kind === 'flat_if_true') x.push(v === true || v === 'true' ? 1 : 0);
  }
  return x;
}

function multiplierOf(rules, factors, skipId = null) {
  let m = 1;
  for (const f of rules.factors) {
    if (f.id === skipId) continue;
    if (f.kind === 'multiplier_choice') m *= f.options.find((o) => o.value === factors[f.id]).multiplier;
    if (f.kind === 'multiplier_per_unit') m *= 1 + Number(factors[f.id]) * f.multiplier_per_unit;
  }
  return m;
}

// ---- Small linear algebra ---------------------------------------------------

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) throw new Error('Calibration could not solve: not enough variety in the data.');
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

const roundStep = (v, step) => Math.round(v / step) * step;
const tidy = (v) => Number(v.toFixed(4));

// ---- Fitting ---------------------------------------------------------------

/**
 * Suggest updated rules.
 * @returns {{ rules, changes, trainedOn }}
 */
export function suggestRules(current, entries, options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const data = entries.filter(usableForCalibration);
  const params = additiveParams(current);
  if (data.length < params.length) {
    throw new Error(`Need at least ${params.length} completed entries with confirmed factors to suggest new weights; the log has ${data.length}.`);
  }

  const proposed = clone(current);
  const prior = params.map((p) => p.get(current));
  const scale = prior.map((w) => Math.max(Math.abs(w), 1e-3));
  const X = data.map((e) => featureVector(current, e.confirmed_factors));
  const y = data.map((e) => e.actual_hours);

  for (let it = 0; it < opt.iterations; it++) {
    // 1) Additive weights, given the current multipliers.
    const n = params.length;
    const A = Array.from({ length: n }, () => Array(n).fill(0));
    const b = Array(n).fill(0);
    data.forEach((e, i) => {
      const t = y[i] / multiplierOf(proposed, e.confirmed_factors);
      const r = X[i].map((x) => x / t); // relative residual: 1 - r.w
      for (let j = 0; j < n; j++) {
        b[j] += r[j];
        for (let k = 0; k < n; k++) A[j][k] += r[j] * r[k];
      }
    });
    for (let j = 0; j < n; j++) {
      const d = opt.lambda / (scale[j] * scale[j]);
      A[j][j] += d;
      b[j] += d * prior[j];
    }
    solve(A, b).forEach((w, j) => params[j].set(proposed, Math.max(0, w)));

    // 2) Multipliers, given the additive part.
    const additive = (e) => featureVector(proposed, e.confirmed_factors)
      .reduce((s, x, j) => s + x * params[j].get(proposed), 0);
    proposed.factors.forEach((f, fi) => {
      const priorF = current.factors[fi];
      if (f.kind === 'multiplier_choice') {
        f.options.forEach((o, oi) => {
          const m0 = priorF.options[oi].multiplier;
          if (m0 === 1) return; // the reference option stays at x1.0
          const logs = data.filter((e) => e.confirmed_factors[f.id] === o.value)
            .map((e) => Math.log(e.actual_hours / (additive(e) * multiplierOf(proposed, e.confirmed_factors, f.id))));
          const k = opt.shrinkRecords;
          o.multiplier = Math.max(1, Math.exp((logs.reduce((s, v) => s + v, 0) + k * Math.log(m0)) / (logs.length + k)));
        });
      } else if (f.kind === 'multiplier_per_unit') {
        const c0 = priorF.multiplier_per_unit;
        const implied = data.filter((e) => Number(e.confirmed_factors[f.id]) > 0).map((e) => {
          const ratio = e.actual_hours / (additive(e) * multiplierOf(proposed, e.confirmed_factors, f.id));
          return (ratio - 1) / Number(e.confirmed_factors[f.id]);
        });
        const k = opt.shrinkRecords;
        f.multiplier_per_unit = Math.max(0, (implied.reduce((s, v) => s + v, 0) + k * c0) / (implied.length + k));
      }
    });
  }

  // Round to numbers a person would write down.
  params.forEach((p) => p.set(proposed, tidy(roundStep(p.get(proposed), p.step))));
  for (const f of proposed.factors) {
    if (f.kind === 'multiplier_choice') f.options.forEach((o) => { o.multiplier = tidy(roundStep(o.multiplier, 0.05)); });
    if (f.kind === 'multiplier_per_unit') f.multiplier_per_unit = tidy(roundStep(f.multiplier_per_unit, 0.05));
  }

  const changes = describeChanges(current, proposed);
  const n = Number(String(current.version).replace(/\D/g, '')) || 1;
  Object.assign(proposed, {
    version: `v${n + 1}`,
    status: 'proposed',
    based_on: current.version,
    description: `Weights refitted from ${data.length} completed log entries, starting from rules ${current.version}. SIMULATED data.`,
    calibration: {
      method: 'Relative least squares on confirmed factors vs actual hours, with every weight shrunk toward the previous version.',
      trained_on: data.map((e) => e.id),
      lambda: opt.lambda,
    },
    changelog: changes.map((c) => c.text),
  });
  return { rules: proposed, changes, trainedOn: data.map((e) => e.id) };
}

/** List every number that changed, with a sentence for the changelog. */
export function describeChanges(from, to) {
  const changes = [];
  const add = (key, label, unitLabel, a, b) => {
    if (Math.abs(a - b) < 1e-9) return;
    const pct = a === 0 ? null : (b - a) / a;
    changes.push({
      key, label, from: a, to: b, pct,
      text: `${label}: ${a} → ${b} ${unitLabel}${pct === null ? '' : ` (${pct > 0 ? '+' : ''}${Math.round(pct * 100)}%)`}`,
    });
  };
  add('base', from.base_label, 'h', from.base_hours, to.base_hours);
  from.factors.forEach((f, i) => {
    const g = to.factors[i];
    if (f.kind === 'per_unit') add(f.id, f.label, `h per ${f.unit}`, f.hours_per_unit, g.hours_per_unit);
    if (f.kind === 'flat_if_true') add(f.id, f.label, 'h if yes', f.hours, g.hours);
    if (f.kind === 'multiplier_per_unit') add(f.id, f.label, `x per ${f.unit}`, f.multiplier_per_unit, g.multiplier_per_unit);
    if (f.kind === 'multiplier_choice') {
      f.options.forEach((o, oi) => add(`${f.id}.${o.value}`, `${f.label}, ${o.label}`, 'x', o.multiplier, g.options[oi].multiplier));
    }
  });
  return changes;
}

// ---- Evaluation -------------------------------------------------------------

/**
 * Accuracy of a rules version on some entries.
 * basis 'intake' uses what was known when the request came in (stated factors,
 * unknowns fall back to defaults); 'confirmed' uses the full, confirmed scope.
 */
export function evaluate(rules, entries, basis = 'intake') {
  const pcts = [];
  for (const e of entries) {
    if (!(e.actual_hours > 0)) continue;
    const inputs = basis === 'confirmed' ? e.confirmed_factors : e.stated_factors;
    if (!inputs) continue;
    const r = estimate(rules, inputs);
    if (!r.ok) continue;
    pcts.push((r.total - e.actual_hours) / e.actual_hours);
  }
  if (!pcts.length) return { count: 0 };
  return {
    count: pcts.length,
    meanAbsPct: pcts.reduce((s, p) => s + Math.abs(p), 0) / pcts.length,
    meanSignedPct: pcts.reduce((s, p) => s + p, 0) / pcts.length,
    within20: pcts.filter((p) => Math.abs(p) <= 0.2).length / pcts.length,
  };
}

/**
 * True when the log holds completed entries the rules were not fitted on yet.
 * Refitting on the same entries again only drifts the weights further and keeps
 * reusing the held-out records to pick a winner, so the app refuses it.
 */
export function hasNewTrainingData(rules, train) {
  const fitted = rules?.calibration?.trained_on;
  if (!Array.isArray(fitted)) return train.length > 0;
  const seen = new Set(fitted);
  return train.some((e) => !seen.has(e.id));
}

/** Split log entries into the set used to fit and the held-out set used to check. */
export function splitForCalibration(entries) {
  return {
    train: entries.filter((e) => e.split !== 'holdout' && usableForCalibration(e)),
    holdout: entries.filter((e) => e.split === 'holdout' && e.actual_hours > 0),
  };
}

/**
 * Accuracy over time: completed entries grouped by the month they were received,
 * each month re-estimated with every rules version from what was known at intake.
 * Returns the months, one series per version, and the first month that holds
 * held-out records (never used to fit any version).
 */
export function accuracyTrend(versions, entries, basis = 'intake') {
  const done = entries.filter((e) => e.actual_hours > 0 && e.created);
  const byMonth = new Map();
  for (const e of done) {
    const m = String(e.created).slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push(e);
  }
  const months = [...byMonth.keys()].sort();
  const series = versions.map((rules) => ({
    version: rules.version,
    points: months.map((month) => {
      const r = evaluate(rules, byMonth.get(month), basis);
      return { month, mae: r.count ? r.meanAbsPct : null, count: r.count || 0 };
    }),
  }));
  const holdoutMonths = done.filter((e) => e.split === 'holdout').map((e) => String(e.created).slice(0, 7)).sort();
  return { months, series, holdoutFrom: holdoutMonths[0] || null };
}
