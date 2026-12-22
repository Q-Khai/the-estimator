import { estimate } from './engine.js';
import { initLog } from './log-view.js';

const RULES_URL = 'rules/rules.v1.json';

const form = document.getElementById('factor-form');
const output = document.getElementById('estimate-output');
const versionEl = document.getElementById('rules-version');

let rules = null;
let lastInputs = null;
let lastResult = null;

const fmtHours = (h) => `${Number(h.toFixed(2))}h`;
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function controlFor(factor) {
  const id = `f-${factor.id}`;
  switch (factor.kind) {
    case 'per_unit':
    case 'multiplier_per_unit':
      return `<input type="number" id="${id}" name="${factor.id}" min="${factor.min}" max="${factor.max}" step="1" inputmode="numeric" value="${factor.default}">`;
    case 'flat_if_true':
      return `<select id="${id}" name="${factor.id}">
          <option value="false"${factor.default ? '' : ' selected'}>No</option>
          <option value="true"${factor.default ? ' selected' : ''}>Yes</option>
        </select>`;
    case 'multiplier_choice':
      return `<select id="${id}" name="${factor.id}">${factor.options
        .map((o) => `<option value="${o.value}"${o.value === factor.default ? ' selected' : ''}>${escapeHtml(o.label)}</option>`)
        .join('')}</select>`;
    default:
      return '';
  }
}

function renderForm() {
  form.innerHTML = rules.factors
    .map(
      (f) => `
      <div class="field" data-id="${f.id}">
        <div class="field-top">
          <label for="f-${f.id}">${escapeHtml(f.label)}</label>
          <label class="unknown-toggle">
            <input type="checkbox" data-unknown="${f.id}" checked> Unknown
          </label>
        </div>
        ${controlFor(f)}
        <p class="help">${escapeHtml(f.help)}</p>
        <p class="error" id="err-${f.id}" role="alert"></p>
      </div>`
    )
    .join('');
  syncDisabled();
}

function syncDisabled() {
  for (const f of rules.factors) {
    const unknown = form.querySelector(`[data-unknown="${f.id}"]`).checked;
    const control = form.querySelector(`[name="${f.id}"]`);
    control.disabled = unknown;
    control.closest('.field').classList.toggle('is-unknown', unknown);
  }
}

function readInputs() {
  const inputs = {};
  for (const f of rules.factors) {
    const unknown = form.querySelector(`[data-unknown="${f.id}"]`).checked;
    if (unknown) {
      inputs[f.id] = null;
      continue;
    }
    const raw = form.querySelector(`[name="${f.id}"]`).value;
    if (f.kind === 'per_unit' || f.kind === 'multiplier_per_unit') {
      inputs[f.id] = raw === '' ? 'empty' : Number(raw);
    } else if (f.kind === 'flat_if_true') {
      inputs[f.id] = raw === 'true';
    } else {
      inputs[f.id] = raw;
    }
  }
  return inputs;
}

function renderEstimate() {
  const inputs = readInputs();
  const result = estimate(rules, inputs);
  lastInputs = inputs;
  lastResult = result;
  document.getElementById('save-btn').disabled = !result.ok;

  for (const f of rules.factors) {
    document.getElementById(`err-${f.id}`).textContent = '';
    form.querySelector(`[data-id="${f.id}"]`).classList.remove('has-error');
  }

  if (!result.ok) {
    for (const e of result.errors) {
      document.getElementById(`err-${e.id}`).textContent = e.message;
      form.querySelector(`[data-id="${e.id}"]`).classList.add('has-error');
    }
    output.innerHTML = `<p class="notice">Fix the highlighted factor${result.errors.length > 1 ? 's' : ''} to see an estimate.</p>`;
    return;
  }

  const assumedCount = result.assumptions.length;
  const lineRows = result.lines
    .map(
      (l) => `<tr class="${l.assumed ? 'assumed' : ''}">
        <th scope="row">${escapeHtml(l.label)}${l.assumed ? ' <span class="tag">assumed</span>' : ''}<span class="detail">${escapeHtml(l.detail)}</span></th>
        <td>${fmtHours(l.hours)}</td></tr>`
    )
    .join('');
  const multRows = result.multipliers
    .map(
      (m) => `<tr class="${m.assumed ? 'assumed' : ''}">
        <th scope="row">${escapeHtml(m.label)}${m.assumed ? ' <span class="tag">assumed</span>' : ''}<span class="detail">${escapeHtml(m.detail)}</span></th>
        <td>x${Number(m.factor.toFixed(3))}</td></tr>`
    )
    .join('');

  const assumptionList = assumedCount
    ? `<div class="assumptions">
        <h3>Assumptions to confirm with the client (${assumedCount})</h3>
        <ul>${result.assumptions.map((a) => `<li><strong>${escapeHtml(a.label)}:</strong> assumed ${escapeHtml(a.value)}</li>`).join('')}</ul>
      </div>`
    : `<p class="all-known">No assumptions: every factor came from the request.</p>`;

  output.innerHTML = `
    <div class="total">
      <span class="total-value">${result.total}</span><span class="total-unit">hours</span>
    </div>
    <p class="formula muted">${fmtHours(result.subtotal)} base work x ${Number(result.combinedMultiplier.toFixed(3))} complexity, rounded to ${rules.rounding_hours}h</p>
    <table class="breakdown">
      <caption>Base work</caption>
      <tbody>${lineRows}</tbody>
      <tfoot><tr><th scope="row">Subtotal</th><td>${fmtHours(result.subtotal)}</td></tr></tfoot>
    </table>
    <table class="breakdown">
      <caption>Complexity multipliers</caption>
      <tbody>${multRows}</tbody>
      <tfoot><tr><th scope="row">Combined</th><td>x${Number(result.combinedMultiplier.toFixed(3))}</td></tr></tfoot>
    </table>
    ${assumptionList}`;
}

function getCurrent() {
  return {
    name: document.getElementById('request-name').value,
    requestText: document.getElementById('request-text').value,
    inputs: lastInputs,
    result: lastResult,
  };
}

// Put a logged request back into the form, so it can be reviewed or re-estimated.
function loadIntoForm(entry) {
  document.getElementById('request-name').value = entry.name || '';
  document.getElementById('request-text').value = entry.request_text || '';
  renderForm();
  for (const f of rules.factors) {
    const value = entry.stated_factors?.[f.id];
    const unknown = value === null || value === undefined;
    form.querySelector(`[data-unknown="${f.id}"]`).checked = unknown;
    if (!unknown) form.querySelector(`[name="${f.id}"]`).value = String(value);
  }
  syncDisabled();
  renderEstimate();
  document.getElementById('request-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function init() {
  try {
    const res = await fetch(RULES_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    rules = await res.json();
  } catch (err) {
    output.innerHTML = `<p class="notice">Could not load the rules file (${escapeHtml(err.message)}). Serve the folder over HTTP, e.g. <code>npm start</code>.</p>`;
    return;
  }
  versionEl.textContent = `Rules ${rules.version} (${rules.status}), computed by fixed rules, not AI.`;
  renderForm();
  renderEstimate();

  form.addEventListener('input', renderEstimate);
  form.addEventListener('change', (e) => {
    if (e.target.matches('[data-unknown]')) {
      syncDisabled();
      if (!e.target.checked) form.querySelector(`[name="${e.target.dataset.unknown}"]`).focus();
    }
    renderEstimate();
  });
  document.getElementById('reset-btn').addEventListener('click', () => {
    renderForm();
    renderEstimate();
  });
  for (const id of ['request-text', 'request-name']) {
    document.getElementById(id).addEventListener('input', () => {
      document.getElementById('save-status').textContent = '';
    });
  }

  await initLog({ rules, getCurrent, loadIntoForm });
}

init();
