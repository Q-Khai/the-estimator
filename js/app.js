import { estimate } from './engine.js';
import { initLog } from './log-view.js';
import { initCalibration } from './calibrate-view.js';
import { questionsFor, questionsEmail } from './questions.js';
import { initAiReader } from './ai-view.js';
import { t, applyStatic, setLang, onLangChange, factorLabel, factorHelp, optionLabel, unitName, baseLabel } from './i18n.js';

const RULES_INDEX_URL = 'rules/index.json';
const CUSTOM_RULES_KEY = 'estimator.rules.custom.v1';
const ACTIVE_RULES_KEY = 'estimator.rules.active.v1';

const form = document.getElementById('factor-form');
const output = document.getElementById('estimate-output');
const versionEl = document.getElementById('rules-version');

let rules = null;
let shippedRules = [];
let customRules = [];
let calibration = null;
let aiReader = null;
let lastQuestions = [];
let lastInputs = null;
let lastResult = null;
let log = null;
// Where each factor value came from: 'ai' (applied from the AI reading) or 'edited' (changed after it).
let sources = {};
let prevTotal = null;
let lastDelta = 0;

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
          <option value="false"${factor.default ? '' : ' selected'}>${t('no')}</option>
          <option value="true"${factor.default ? ' selected' : ''}>${t('yes')}</option>
        </select>`;
    case 'multiplier_choice':
      return `<select id="${id}" name="${factor.id}">${factor.options
        .map((o) => `<option value="${o.value}"${o.value === factor.default ? ' selected' : ''}>${escapeHtml(optionLabel(factor, o))}</option>`)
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
        <div class="field-main">
          <div class="field-name">
            <label for="f-${f.id}">${escapeHtml(factorLabel(f))}</label>
            <span class="chip" data-source="${f.id}"></span>
          </div>
          <p class="help">${escapeHtml(factorHelp(f))}</p>
        </div>
        <div class="field-control">
          ${controlFor(f)}
          <label class="unknown-toggle">
            <input type="checkbox" data-unknown="${f.id}" checked> ${t('f.unknown')}
          </label>
        </div>
        <p class="error" id="err-${f.id}" role="alert"></p>
      </div>`
    )
    .join('');
  syncDisabled();
}

function syncSources() {
  for (const f of rules.factors) {
    const chip = form.querySelector(`[data-source="${f.id}"]`);
    const unknown = form.querySelector(`[data-unknown="${f.id}"]`).checked;
    const src = unknown ? null : sources[f.id];
    chip.className = `chip${src ? ` chip-${src}` : ''}`;
    chip.textContent = src === 'ai' ? t('f.srcAi') : src === 'edited' ? t('f.srcEdited') : '';
    chip.title = src === 'ai' ? t('f.srcAiTitle') : src === 'edited' ? t('f.srcEditedTitle') : '';
  }
}

function syncDisabled() {
  for (const f of rules.factors) {
    const unknown = form.querySelector(`[data-unknown="${f.id}"]`).checked;
    const control = form.querySelector(`[name="${f.id}"]`);
    control.disabled = unknown;
    control.closest('.field').classList.toggle('is-unknown', unknown);
  }
  syncSources();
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

const factorOf = (id) => rules.factors.find((f) => f.id === id);

function errorText(e) {
  const f = factorOf(e.id);
  if (!e.code || !f) return e.message;
  return t(`err.${e.code}`, { label: factorLabel(f), min: f.min, max: f.max, value: e.value });
}

// Value as shown to the reader: Yes/No and option labels in the interface language.
function shownValue(f, value) {
  if (!f) return String(value);
  if (f.kind === 'flat_if_true') return t(value ? 'yes' : 'no');
  if (f.kind === 'multiplier_choice') {
    const o = f.options.find((x) => x.value === value);
    return o ? optionLabel(f, o) : String(value);
  }
  return String(value);
}

function lineLabel(line) {
  if (line.id === 'base') return baseLabel(rules);
  const f = factorOf(line.id);
  return f ? factorLabel(f) : line.label;
}

// The engine writes details in English; rebuild them from the inputs so they follow the interface language.
function lineDetail(line) {
  if (line.id === 'base') return t('est.fixed');
  const f = factorOf(line.id);
  if (!f) return line.detail;
  const raw = lastInputs?.[f.id];
  const value = raw === null || raw === undefined ? f.default : raw;
  switch (f.kind) {
    case 'per_unit':
      return t('est.unitDetail', { n: value, unit: unitName(f), rate: `${f.hours_per_unit}h` }) + (f.free_units ? t('est.freeUnits', { n: f.free_units }) : '');
    case 'multiplier_per_unit':
      return t('est.unitDetail', { n: value, unit: unitName(f), rate: f.multiplier_per_unit });
    case 'flat_if_true':
      return value ? t('est.yesPlus', { h: f.hours }) : t('no');
    case 'multiplier_choice':
      return shownValue(f, value);
    default:
      return line.detail;
  }
}

// Redraw everything that has text, keeping what the user has entered.
function rerenderForLanguage() {
  if (!rules) return;
  const saved = rules.factors.map((f) => ({
    id: f.id,
    unknown: form.querySelector(`[data-unknown="${f.id}"]`).checked,
    value: form.querySelector(`[name="${f.id}"]`).value,
  }));
  renderForm();
  for (const s of saved) {
    form.querySelector(`[data-unknown="${s.id}"]`).checked = s.unknown;
    form.querySelector(`[name="${s.id}"]`).value = s.value;
  }
  syncDisabled();
  renderRulesPicker();
  renderEstimate();
  document.getElementById('save-status').textContent = '';
  log?.refresh();
  calibration?.rerender();
  aiReader?.rerender();
}
onLangChange(rerenderForLanguage);

function renderEstimate() {
  const inputs = readInputs();
  const result = estimate(rules, inputs);
  lastInputs = inputs;
  lastResult = result;
  document.getElementById('save-btn').disabled = !result.ok;
  let changed = false;
  if (result.ok) {
    if (prevTotal !== null && result.total !== prevTotal) {
      lastDelta = result.total - prevTotal;
      changed = true;
    }
    prevTotal = result.total;
  }

  for (const f of rules.factors) {
    document.getElementById(`err-${f.id}`).textContent = '';
    form.querySelector(`[data-id="${f.id}"]`).classList.remove('has-error');
  }

  if (!result.ok) {
    for (const e of result.errors) {
      document.getElementById(`err-${e.id}`).textContent = errorText(e);
      form.querySelector(`[data-id="${e.id}"]`).classList.add('has-error');
    }
    output.innerHTML = `<p class="notice">${t('est.fix', { n: result.errors.length })}</p>`;
    return;
  }

  const assumedCount = result.assumptions.length;
  const lineRows = result.lines
    .map(
      (l) => `<tr class="${l.assumed ? 'assumed' : ''}">
        <th scope="row">${escapeHtml(lineLabel(l))}${l.assumed ? ` <span class="tag">${t('est.assumed')}</span>` : ''}<span class="detail">${escapeHtml(lineDetail(l))}</span></th>
        <td>${fmtHours(l.hours)}</td></tr>`
    )
    .join('');
  const multRows = result.multipliers
    .map(
      (m) => `<tr class="${m.assumed ? 'assumed' : ''}">
        <th scope="row">${escapeHtml(lineLabel(m))}${m.assumed ? ` <span class="tag">${t('est.assumed')}</span>` : ''}<span class="detail">${escapeHtml(lineDetail(m))}</span></th>
        <td>x${Number(m.factor.toFixed(3))}</td></tr>`
    )
    .join('');

  lastQuestions = questionsFor(result.assumptions);
  const assumptionList = assumedCount
    ? `<div class="assumptions">
        <h3>${t('est.assumptions', { n: assumedCount })}</h3>
        <ul>${result.assumptions.map((a) => `<li><strong>${escapeHtml(lineLabel(a))}:</strong> ${escapeHtml(t('est.assumedValue', { value: shownValue(factorOf(a.id), a.raw) }))}</li>`).join('')}</ul>
      </div>
      <div class="questions">
        <h3>${t('est.questions')}</h3>
        ${t('est.questionsNote') ? `<p class="muted content-note">${t('est.questionsNote')}</p>` : ''}
        <ol>${lastQuestions.map((q) => `<li>${escapeHtml(q.question)}</li>`).join('')}</ol>
        <button type="button" class="btn btn-ghost btn-small" id="copy-questions">${t('est.copy')}</button>
        <span class="copy-status" id="copy-status" role="status"></span>
      </div>`
    : `<p class="all-known">${t('est.allKnown')}</p>`;

  const delta = lastDelta
    ? `<span class="delta ${lastDelta > 0 ? 'delta-up' : 'delta-down'}">${escapeHtml(t('est.delta', { sign: lastDelta > 0 ? '+' : '−', h: Number(Math.abs(lastDelta).toFixed(2)) }))}</span>`
    : '';
  output.innerHTML = `
    <div class="total${changed ? ' is-changed' : ''}">
      <span class="total-value">${result.total}</span><span class="total-unit">${t('est.hours')}</span>${delta}
    </div>
    <p class="formula muted">${t('est.formula', { subtotal: fmtHours(result.subtotal), mult: Number(result.combinedMultiplier.toFixed(3)), round: rules.rounding_hours })}</p>
    <table class="breakdown">
      <caption>${t('est.base')}</caption>
      <tbody>${lineRows}</tbody>
      <tfoot><tr><th scope="row">${t('est.subtotal')}</th><td>${fmtHours(result.subtotal)}</td></tr></tfoot>
    </table>
    <table class="breakdown">
      <caption>${t('est.mults')}</caption>
      <tbody>${multRows}</tbody>
      <tfoot><tr><th scope="row">${t('est.combined')}</th><td>x${Number(result.combinedMultiplier.toFixed(3))}</td></tr></tfoot>
    </table>
    ${assumptionList}`;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the choice lasts for this visit only */
  }
}

function allRules() {
  return [...shippedRules, ...customRules];
}

function describeRules(r) {
  if (r.source === 'browser') return t('rules.browser', { v: r.version });
  return t(r.status === 'baseline' ? 'rules.baseline' : 'rules.calibrated', { v: r.version });
}

function renderRulesPicker() {
  const select = document.getElementById('rules-select');
  select.innerHTML = allRules()
    .map((r) => `<option value="${escapeHtml(r.version)}"${r.version === rules.version ? ' selected' : ''}>${escapeHtml(describeRules(r))}</option>`)
    .join('');
  versionEl.textContent = rules.based_on ? t('rules.noteCalibrated', { v: rules.version, from: rules.based_on }) : t('rules.noteBaseline');
}

function setActiveRules(version) {
  const next = allRules().find((r) => r.version === version);
  if (!next) return;
  rules = next;
  writeStored(ACTIVE_RULES_KEY, version);
  renderRulesPicker();
  renderEstimate();
  calibration?.refresh();
  aiReader?.refresh();
}

function getCurrent() {
  return {
    name: document.getElementById('request-name').value,
    requestText: document.getElementById('request-text').value,
    inputs: lastInputs,
    result: lastResult,
  };
}

// Set the factor form from a set of inputs (null = Unknown), e.g. a reviewed AI reading.
function applyInputs(inputs) {
  sources = {};
  for (const f of rules.factors) if (inputs[f.id] !== null && inputs[f.id] !== undefined) sources[f.id] = 'ai';
  renderForm();
  for (const f of rules.factors) {
    const value = inputs[f.id];
    const unknown = value === null || value === undefined;
    form.querySelector(`[data-unknown="${f.id}"]`).checked = unknown;
    if (!unknown) form.querySelector(`[name="${f.id}"]`).value = String(value);
  }
  syncDisabled();
  renderEstimate();
  document.getElementById('factors-title').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Put a logged request back into the form, so it can be reviewed or re-estimated.
function loadIntoForm(entry) {
  sources = {};
  showView('workspace', true);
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

// Three views share one page: the workspace, the estimate log and the rules. The hash picks one.
const VIEWS = ['workspace', 'log', 'improve'];
function showView(name, updateHash = false) {
  const view = VIEWS.includes(name) ? name : 'workspace';
  for (const el of document.querySelectorAll('[data-view]')) el.hidden = el.dataset.view !== view;
  for (const a of document.querySelectorAll('[data-view-link]')) {
    if (a.dataset.viewLink === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (updateHash && location.hash !== `#${view}`) history.pushState(null, '', `#${view}`);
  window.scrollTo(0, 0);
}

async function init() {
  showView(location.hash.slice(1));
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
  applyStatic();
  for (const btn of document.querySelectorAll('[data-lang]')) btn.addEventListener('click', () => setLang(btn.dataset.lang));
  try {
    const index = await fetchJson(RULES_INDEX_URL);
    shippedRules = await Promise.all(index.versions.map((v) => fetchJson(v.file)));
  } catch (err) {
    output.innerHTML = `<p class="notice">${t('est.loadRulesFailed', { msg: escapeHtml(err.message) })}</p>`;
    return;
  }
  customRules = readStored(CUSTOM_RULES_KEY, []);
  const wanted = readStored(ACTIVE_RULES_KEY, null);
  rules = allRules().find((r) => r.version === wanted) || shippedRules[shippedRules.length - 1];
  renderRulesPicker();
  renderForm();
  renderEstimate();

  form.addEventListener('input', (e) => {
    const id = e.target.name;
    if (id && sources[id] === 'ai') {
      sources[id] = 'edited';
      syncSources();
    }
    renderEstimate();
  });
  form.addEventListener('change', (e) => {
    if (e.target.matches('[data-unknown]')) {
      syncDisabled();
      if (!e.target.checked) form.querySelector(`[name="${e.target.dataset.unknown}"]`).focus();
    }
    renderEstimate();
  });
  document.getElementById('reset-btn').addEventListener('click', () => {
    sources = {};
    renderForm();
    renderEstimate();
  });
  for (const id of ['request-text', 'request-name']) {
    document.getElementById(id).addEventListener('input', () => {
      document.getElementById('save-status').textContent = '';
    });
  }

  output.addEventListener('click', async (e) => {
    if (e.target.id !== 'copy-questions') return;
    const text = questionsEmail(lastQuestions, lastResult.total);
    const status = document.getElementById('copy-status');
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = t('est.copied');
    } catch {
      status.textContent = t('est.copyBlocked');
    }
  });
  document.getElementById('rules-select').addEventListener('change', (e) => setActiveRules(e.target.value));
  aiReader = await initAiReader({ getRules: () => rules, applyInputs });

  log = await initLog({ rules, getCurrent, loadIntoForm, onChange: () => calibration?.refresh() });
  calibration = initCalibration({
    getEntries: log.getEntries,
    getVersions: allRules,
    getActive: () => rules,
    onApprove: (approved) => {
      customRules = [...customRules, { ...approved, source: 'browser' }];
      writeStored(CUSTOM_RULES_KEY, customRules);
      renderRulesPicker();
      setActiveRules(approved.version);
    },
    onDelete: (version) => {
      customRules = customRules.filter((r) => r.version !== version);
      writeStored(CUSTOM_RULES_KEY, customRules);
      if (rules.version === version) rules = shippedRules[shippedRules.length - 1];
      renderRulesPicker();
      setActiveRules(rules.version);
    },
  });
}

init();
