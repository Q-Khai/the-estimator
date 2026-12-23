// Deterministic estimation engine.
// Same rules + same inputs always give the same hours. No AI is involved here.
//
// inputs: { [factorId]: value }  where value === null (or missing) means "unknown".
// Unknown factors fall back to the factor's default and are reported as assumptions,
// so the estimate always shows what it had to guess.

export function roundTo(value, step) {
  if (!step) return value;
  return Math.round(value / step) * step;
}

function isUnknown(value) {
  return value === null || value === undefined || value === '';
}

function toNumber(value) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 'yes' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 'no' || value === 0 || value === '0') return false;
  return null;
}

function formatChoice(factor, value) {
  const option = factor.options.find((o) => o.value === value);
  return option ? option.label : String(value);
}

/** Check every input against its factor definition. Returns a list of { id, message }. */
export function validateInputs(rules, inputs = {}) {
  const errors = [];
  for (const factor of rules.factors) {
    const raw = inputs[factor.id];
    if (isUnknown(raw)) continue;
    if (factor.kind === 'per_unit' || factor.kind === 'multiplier_per_unit') {
      const n = toNumber(raw);
      if (Number.isNaN(n)) {
        errors.push({ id: factor.id, code: 'nan', message: `${factor.label} must be a number.` });
      } else if (!Number.isInteger(n)) {
        errors.push({ id: factor.id, code: 'int', message: `${factor.label} must be a whole number.` });
      } else if (n < factor.min || n > factor.max) {
        errors.push({ id: factor.id, code: 'range', message: `${factor.label} must be between ${factor.min} and ${factor.max}.` });
      }
    } else if (factor.kind === 'flat_if_true') {
      if (toBoolean(raw) === null) {
        errors.push({ id: factor.id, code: 'bool', message: `${factor.label} must be yes or no.` });
      }
    } else if (factor.kind === 'multiplier_choice') {
      if (!factor.options.some((o) => o.value === raw)) {
        errors.push({ id: factor.id, code: 'option', value: raw, message: `${factor.label} has an unknown option "${raw}".` });
      }
    }
  }
  return errors;
}

/**
 * Compute an estimate.
 * Hours = (base + sum of additive lines) x product of multipliers, rounded.
 */
export function estimate(rules, inputs = {}) {
  const errors = validateInputs(rules, inputs);
  if (errors.length) {
    return { ok: false, errors, rulesVersion: rules.version };
  }

  const lines = [{ id: 'base', label: rules.base_label, detail: 'Fixed', hours: rules.base_hours }];
  const multipliers = [];
  const assumptions = [];

  for (const factor of rules.factors) {
    const raw = inputs[factor.id];
    const unknown = isUnknown(raw);
    const value = unknown ? factor.default : raw;

    if (unknown) {
      let shown = value;
      if (factor.kind === 'multiplier_choice') shown = formatChoice(factor, value);
      if (factor.kind === 'flat_if_true') shown = value ? 'Yes' : 'No';
      assumptions.push({ id: factor.id, label: factor.label, value: shown, raw: value });
    }

    switch (factor.kind) {
      case 'per_unit': {
        const n = toNumber(value);
        const billable = Math.max(0, n - (factor.free_units || 0));
        const free = factor.free_units ? ` (first ${factor.free_units} included)` : '';
        lines.push({
          id: factor.id,
          label: factor.label,
          detail: `${n} ${factor.unit}${n === 1 ? '' : 's'} x ${factor.hours_per_unit}h${free}`,
          hours: billable * factor.hours_per_unit,
          assumed: unknown,
        });
        break;
      }
      case 'flat_if_true': {
        const on = toBoolean(value);
        lines.push({
          id: factor.id,
          label: factor.label,
          detail: on ? `Yes, +${factor.hours}h` : 'No',
          hours: on ? factor.hours : 0,
          assumed: unknown,
        });
        break;
      }
      case 'multiplier_choice': {
        const option = factor.options.find((o) => o.value === value);
        multipliers.push({
          id: factor.id,
          label: factor.label,
          detail: option.label,
          factor: option.multiplier,
          assumed: unknown,
        });
        break;
      }
      case 'multiplier_per_unit': {
        const n = toNumber(value);
        multipliers.push({
          id: factor.id,
          label: factor.label,
          detail: `${n} ${factor.unit}${n === 1 ? '' : 's'} x ${factor.multiplier_per_unit}`,
          factor: 1 + n * factor.multiplier_per_unit,
          assumed: unknown,
        });
        break;
      }
      default:
        throw new Error(`Unknown factor kind "${factor.kind}" for ${factor.id}`);
    }
  }

  const subtotal = lines.reduce((sum, l) => sum + l.hours, 0);
  const combinedMultiplier = multipliers.reduce((p, m) => p * m.factor, 1);
  const total = roundTo(subtotal * combinedMultiplier, rules.rounding_hours);

  return {
    ok: true,
    rulesVersion: rules.version,
    lines,
    multipliers,
    subtotal,
    combinedMultiplier,
    total,
    assumptions,
  };
}
