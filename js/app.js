import { estimate } from './engine.js';
import { statusOf } from './log.js';
import { initLog } from './log-view.js';
import { initCalibration } from './calibrate-view.js';
import { questionsFor, questionsEmail } from './questions.js';
import { initAiReader } from './ai-view.js';
import { initFiles } from './file-view.js';
import { initDashboard } from './dashboard-view.js';
import { initHelp } from './help-view.js';
import { info } from './info.js';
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
let fileView = null;
let dashboard = null;
let help = null;
function rerenderForLanguage() {
  help?.rerender();
  fileView?.rerender();
  dashboard?.refresh();
  renderStep();
  renderCrumb();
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
  syncSaved();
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
        <h3>${t('est.assumptions', { n: assumedCount })}${info('help.assumed')}</h3>
        <ul>${result.assumptions.map((a) => `<li><strong>${escapeHtml(lineLabel(a))}:</strong> ${escapeHtml(t('est.assumedValue', { value: shownValue(factorOf(a.id), a.raw) }))}</li>`).join('')}</ul>
      </div>
      <div class="questions">
        <h3>${t('est.questions')}${info('help.questions')}</h3>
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
    ${estimateSheet(result)}
    <div class="total${changed ? ' is-changed' : ''}">
      <span class="total-value">${result.total}</span><span class="total-unit">${t('est.hours')}</span>${info('help.total')}${delta}
    </div>
    <p class="formula muted">${t('est.formula', { subtotal: fmtHours(result.subtotal), mult: Number(result.combinedMultiplier.toFixed(3)), round: rules.rounding_hours })}</p>
    <table class="breakdown">
      <caption>${t('est.base')}</caption>
      <tbody>${lineRows}</tbody>
      <tfoot><tr><th scope="row">${t('est.subtotal')}</th><td>${fmtHours(result.subtotal)}</td></tr></tfoot>
    </table>
    <table class="breakdown">
      <caption>${t('est.mults')}${info('help.mults')}</caption>
      <tbody>${multRows}</tbody>
      <tfoot><tr><th scope="row">${t('est.combined')}</th><td>x${Number(result.combinedMultiplier.toFixed(3))}</td></tr></tfoot>
    </table>
    ${assumptionList}`;
}

// The result as the client-facing summary shown in step 3: hours, days, how much of the
// scope is known, and where the hours come from (base lines plus the complexity uplift).
const HOURS_PER_DAY = 8;
function estimateSheet(result) {
  const name = document.getElementById('request-name').value.trim() || t('est.sheetUntitled');
  const stated = rules.factors.length - result.assumptions.length;
  const uplift = Math.max(0, result.total - result.subtotal);
  const rows = result.lines
    .filter((l) => l.hours > 0)
    .sort((x, y) => y.hours - x.hours)
    .map((l) => ({ label: lineLabel(l), hours: l.hours, assumed: l.assumed }));
  if (uplift > 0) rows.push({ label: t('est.sheetComplexity', { m: Number(result.combinedMultiplier.toFixed(2)) }), hours: uplift, uplift: true });
  const bars = rows.map((r) => {
    const pct = Math.max(0.6, (r.hours / result.total) * 100);
    return `<li class="${r.assumed ? 'is-assumed' : ''}${r.uplift ? ' is-uplift' : ''}">
      <span class="bar-label">${escapeHtml(r.label)}</span>
      <span class="bar-track" aria-hidden="true"><span class="bar-fill" style="width:${pct.toFixed(1)}%"></span></span>
      <span class="bar-val">${fmtHours(Number(r.hours.toFixed(1)))}</span>
    </li>`;
  }).join('');
  const date = new Date().toISOString().slice(0, 10);
  return `<div class="sheet">
    <p class="sheet-kicker">${t('est.sheetKicker')}</p>
    <h3 class="sheet-name">${escapeHtml(name)}</h3>
    <p class="muted sheet-meta">${escapeHtml(t('est.sheetMeta', { v: rules.version, date }))}</p>
    <div class="sheet-kpis">
      <div class="sheet-kpi is-main"><span class="k-val">${result.total}</span><span class="k-lab">${t('est.hours')}</span></div>
      <div class="sheet-kpi"><span class="k-val">≈ ${Math.ceil(result.total / HOURS_PER_DAY)}</span><span class="k-lab">${t('est.sheetDays')}</span></div>
      <div class="sheet-kpi${stated < rules.factors.length ? ' is-warn' : ''}"><span class="k-val">${stated}/${rules.factors.length}</span><span class="k-lab">${t('est.sheetStated')}</span></div>
      <div class="sheet-kpi"><span class="k-val">${result.assumptions.length}</span><span class="k-lab">${t('est.sheetQuestions')}</span></div>
    </div>
    <h4 class="sheet-sub">${t('est.sheetWhere')}</h4>
    <ul class="sheet-bars">${bars}</ul>
    ${result.assumptions.length ? `<p class="muted sheet-legend"><span class="legend-swatch" aria-hidden="true"></span>${t('est.sheetLegend')}</p>` : ''}
  </div>`;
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
  dashboard?.refresh();
}

// What was last saved, so the same estimate is not saved twice.
let savedKey = null;
const currentKey = () => JSON.stringify([
  document.getElementById('request-name').value,
  document.getElementById('request-text').value,
  lastInputs,
  rules?.version,
]);
// Once the request or a factor changes after saving, saving again makes a new entry.
function syncSaved() {
  if (savedKey && savedKey !== currentKey()) {
    savedKey = null;
    savedEntryId = null;
    renderNext();
  }
}

function getCurrent() {
  return {
    name: document.getElementById('request-name').value,
    requestText: document.getElementById('request-text').value,
    inputs: lastInputs,
    result: lastResult,
    savedId: savedKey && savedKey === currentKey() ? savedEntryId : null,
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
  prevTotal = null;
  lastDelta = 0;
  renderEstimate();
  // The factors sit under the reading on the same step: bring them into view.
  document.getElementById('factors-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Put a logged request back into the form, so it can be reviewed or re-estimated.
function loadIntoForm(entry) {
  sources = {};
  savedEntryId = null;
  savedKey = null;
  showView('workspace', true);
  setStep(2);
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
}

// ---- Estimate steps: 1 request, 2 read and check (AI reading, factors, live hours), 3 result and save ----
let step = 1;
let savedEntryId = null;
const STEP_NEXT = { 1: 'ws.next1', 2: 'ws.next2' };

function setStep(n) {
  step = Math.min(3, Math.max(1, n));
  renderStep();
  window.scrollTo(0, 0);
}

function renderStep() {
  const view = document.getElementById('workspace');
  view.dataset.stepCurrent = String(step);
  for (const btn of document.querySelectorAll('[data-step-go]')) {
    const n = Number(btn.dataset.stepGo);
    btn.closest('li').className = n === step ? 'is-current' : n < step ? 'is-done' : '';
    if (n === step) btn.setAttribute('aria-current', 'step');
    else btn.removeAttribute('aria-current');
  }
  document.getElementById('step-back').hidden = step === 1;
  document.getElementById('step-skip').hidden = true; // step 2 shows the factors next to the AI reading
  const next = document.getElementById('step-next');
  next.hidden = step === 3;
  if (STEP_NEXT[step]) next.textContent = t(STEP_NEXT[step]);
  renderNext();
}

function renderNext() {
  const body = document.getElementById('next-body');
  const entry = savedEntryId ? log?.getEntry(savedEntryId) : null;
  if (!entry) {
    body.innerHTML = `
      <ol class="next-list">
        <li>${t('ws.next4a')}</li>
        <li>${t('ws.next4b')}</li>
        <li>${t('ws.next4c')}</li>
      </ol>
      <div class="next-actions">
        <button type="button" class="btn btn-primary" data-next="save">${t('est.save')}</button>
        ${lastResult?.assumptions?.length ? `<button type="button" class="btn btn-ghost" data-next="copy">${t('est.copy')}</button>` : ''}
      </div>`;
    return;
  }
  const waiting = entry.status === 'waiting';
  body.innerHTML = `
    <p class="all-known">${t('ws.savedAs', { id: escapeHtml(entry.id), h: entry.estimate_hours })}</p>
    <p>${waiting ? t('ws.markedWaiting') : t('ws.sendHint')}</p>
    <div class="next-actions">
      ${waiting ? '' : `<button type="button" class="btn btn-primary" data-next="sent">${t('dash.actSend')}</button>`}
      <button type="button" class="btn btn-ghost" data-next="requests">${t('ws.toRequests')}</button>
      <button type="button" class="btn btn-ghost" data-next="new">${t('dash.newEstimate')}</button>
    </div>`;
}

// Clear everything for a new request.
function newEstimate() {
  sources = {};
  savedEntryId = null;
  savedKey = null;
  prevTotal = null;
  lastDelta = 0;
  document.getElementById('request-name').value = '';
  document.getElementById('request-text').value = '';
  document.getElementById('request-text').dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('sample-select').value = '';
  document.getElementById('save-status').textContent = '';
  aiReader?.clear();
  fileView?.clear();
  renderForm();
  renderEstimate();
  showView('workspace', true);
  setStep(1);
}

// Three views share one page: the workspace, the estimate log and the rules. The hash picks one.
const VIEWS = ['dashboard', 'log', 'workspace', 'improve'];
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
function showView(name, updateHash = false) {
  const view = VIEWS.includes(name) ? name : 'dashboard';
  for (const el of document.querySelectorAll('[data-view]')) el.hidden = el.dataset.view !== view;
  for (const a of document.querySelectorAll('[data-view-link]')) {
    if (a.dataset.viewLink === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (updateHash && location.hash !== `#${view}`) history.pushState(null, '', `#${view}`);
  renderCrumb();
  window.scrollTo(0, 0);
}

// Top bar: the current page's name, taken from its navigation link.
function renderCrumb() {
  const link = document.querySelector('[data-view-link][aria-current="page"] [data-i18n]');
  document.getElementById('crumb-page').textContent = link ? link.textContent : '';
}

// Navigation badge: how many requests are not done yet.
function renderOpenCount(entries) {
  const n = entries.filter((e) => statusOf(e) !== 'done').length;
  const el = document.getElementById('nav-open-count');
  el.textContent = n ? String(n) : '';
  el.hidden = !n;
}

async function init() {
  showView(location.hash.slice(1));
  renderStep();
  document.getElementById('step-back').addEventListener('click', () => setStep(step - 1));
  document.getElementById('step-next').addEventListener('click', () => setStep(step + 1));
  document.getElementById('step-skip').addEventListener('click', () => setStep(2));
  for (const btn of document.querySelectorAll('[data-step-go]')) btn.addEventListener('click', () => setStep(Number(btn.dataset.stepGo)));
  document.getElementById('top-new').addEventListener('click', newEstimate);
  help = initHelp();
  // Searching from the top bar shows the matching requests.
  document.getElementById('top-search').addEventListener('input', (e) => {
    if (!log) return;
    if (location.hash !== '#log') showView('log', true);
    log.search(e.target.value);
  });
  document.getElementById('next-body').addEventListener('click', (e) => {
    const act = e.target.closest('[data-next]')?.dataset.next;
    if (act === 'sent' && savedEntryId) { log.setStatus(savedEntryId, 'waiting'); renderNext(); }
    else if (act === 'requests') { showView('log', true); log.show('all', savedEntryId); }
    else if (act === 'new') newEstimate();
    else if (act === 'save') document.getElementById('save-btn').click();
    else if (act === 'copy') document.getElementById('copy-questions')?.click();
  });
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
      syncSaved();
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
  fileView = initFiles();
  aiReader = await initAiReader({ getRules: () => rules, applyInputs });

  log = await initLog({
    rules,
    getCurrent,
    loadIntoForm,
    onChange: (entries) => { calibration?.refresh(); dashboard?.refresh(); renderOpenCount(entries); },
    onSaved: (entry) => { savedEntryId = entry.id; savedKey = currentKey(); setStep(3); },
  });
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
  dashboard = initDashboard({
    getEntries: log.getEntries,
    getVersions: allRules,
    getActive: () => rules,
    setStatus: (id, s) => log.setStatus(id, s),
    openEntry: (id) => log.openDrawer(id),
    goRequests: (filter, focusId) => { showView('log', true); log.show(filter, focusId); },
    newEstimate,
    trySample: () => { newEstimate(); document.getElementById('sample-select').focus(); },
    openHelp: () => help?.open(),
  });
  renderCrumb();
}

init();
