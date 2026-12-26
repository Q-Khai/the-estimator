// Estimate log panel: renders the log, saves entries, records actuals, CSV in/out.
// Entries live in localStorage in this browser only; nothing is sent anywhere.

import {
  entriesFromSamples, entriesFromOpen, makeEntry, withActual, unusualActual, withConfirmed, confirmDraft, withStatus, statusOf, variance, summarize, toCsv, fromCsv, mergeEntries,
} from './log.js';
import { t, factorLabel, optionLabel } from './i18n.js';
import { usableForCalibration } from './calibrate.js';
import { info } from './info.js';

const STORAGE_KEY = 'estimator.log.v1';
const SAMPLES_URL = 'data/samples.json';
const OPEN_URL = 'data/messy.json';
const VIEW_KEY = 'estimator.view.v1';
const OPEN_STATUSES = ['estimated', 'waiting', 'in_progress'];
const STATUS_ORDER = ['estimated', 'waiting', 'in_progress', 'done'];
const BOARD_DONE_LIMIT = 4;
const daysSince = (date) => Math.max(0, Math.round((Date.now() - new Date(`${date}T00:00:00`).getTime()) / 86400000));
const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON_CHECK = '<path d="M20 6 9 17l-5-5"/>';
const ICON_TARGET = '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>';
const ICON_BAND = '<path d="M4 8h16M4 16h16"/><path d="M12 5v14"/>';
const ICON_DOWN = '<path d="M7 7l10 10M17 9v8H9"/>';
const ICON_UP = '<path d="M7 17 17 7M9 7h8v8"/>';
const ICON_GRIP = '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>';
const ICON_X = '<path d="M6 6l12 12M18 6 6 18"/>';
const ICON_OPEN = '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (p) => `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p * 100).toFixed(0)}%`;
const today = () => new Date().toISOString().slice(0, 10);

export async function initLog({ rules, getCurrent, loadIntoForm, onChange = () => {}, onSaved = () => {} }) {
  const el = {
    summary: document.getElementById('log-summary'),
    body: document.getElementById('log-body'),
    filter: document.getElementById('log-filter'),
    status: document.getElementById('log-status'),
    save: document.getElementById('save-btn'),
    saveStatus: document.getElementById('save-status'),
    exportBtn: document.getElementById('export-btn'),
    importInput: document.getElementById('import-input'),
    resetBtn: document.getElementById('reset-log-btn'),
    search: document.getElementById('log-search'),
    view: document.getElementById('log'),
    count: document.getElementById('log-count'),
    boardHint: document.getElementById('board-hint'),
    board: document.getElementById('log-board'),
    tableWrap: document.getElementById('log-table-wrap'),
    viewTable: document.getElementById('view-table'),
    viewBoard: document.getElementById('view-board'),
    drawer: document.getElementById('drawer'),
    drawerBody: document.getElementById('drawer-body'),
    backdrop: document.getElementById('drawer-backdrop'),
  };
  let mode = 'table';
  try { if (localStorage.getItem(VIEW_KEY) === 'board') mode = 'board'; } catch { /* storage blocked */ }
  let drawerId = null;
  let drawerReturn = null;
  const factorIds = rules.factors.map((f) => f.id);
  const labelOf = (id) => {
    const f = rules.factors.find((x) => x.id === id);
    return f ? factorLabel(f) : id;
  };

  let sampleEntries = [];
  try {
    const res = await fetch(SAMPLES_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    sampleEntries = entriesFromSamples((await res.json()).records);
    const open = await fetch(OPEN_URL).then((r) => r.json());
    sampleEntries = [...sampleEntries, ...entriesFromOpen(open.records, rules)];
  } catch (err) {
    setStatus(t('log.samplesFailed', { msg: err.message }), true);
  }

  let storageOk = true;
  let entries = load();
  let highlightId = null;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        // A log saved by an older version lacks newer sample records (e.g. the open requests): add them.
        const stored = JSON.parse(raw);
        const have = new Set(stored.map((e) => e.id));
        return [...stored, ...sampleEntries.filter((e) => !have.has(e.id))];
      }
    } catch {
      storageOk = false;
    }
    return [...sampleEntries];
  }

  function persist() {
    if (!storageOk) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      storageOk = false;
      setStatus(t('log.storageFull'), true);
    }
  }

  function setStatus(msg, isError = false) {
    el.status.textContent = msg;
    el.status.className = `log-status ${msg ? (isError ? 'is-error' : 'is-ok') : ''}`;
  }

  function visible() {
    const f = el.filter.value;
    const q = el.search.value.trim().toLowerCase();
    const list = entries.filter((e) =>
      (f === 'all' ? true : f === 'user' || f === 'sample' ? e.source === f : statusOf(e) === f)
      && (!q || `${e.id} ${e.name}`.toLowerCase().includes(q)));
    // Newest first.
    return list.slice().sort((a, b) => String(b.created).localeCompare(String(a.created)) || b.id.localeCompare(a.id));
  }

  function renderSummary() {
    const s = summarize(entries);
    if (s.count === 0) {
      el.summary.innerHTML = `<p class="log-note">${t('log.noneDone')}</p>`;
      return;
    }
    const tendency = Math.abs(s.meanSignedPct) < 0.03 ? t('log.noLean')
      : t(s.meanSignedPct < 0 ? 'log.under' : 'log.over', { p: Math.abs(s.meanSignedPct * 100).toFixed(0) });
    const stat = (icon, tone, value, label, help) => `<div class="stat">
        <span class="kpi-chip ${tone}" aria-hidden="true">${svg(icon)}</span>
        <div><div class="stat-value">${value}</div><div class="stat-label">${label}${info(help)}</div></div>
      </div>`;
    el.summary.innerHTML = [
      stat(ICON_CHECK, 'status-done', `${s.count}<span class="muted"> / ${s.total}</span>`, t('log.statCount'), 'help.count'),
      stat(ICON_TARGET, 'chip-accent', `${(s.meanAbsPct * 100).toFixed(1)}%`, t('log.statMae'), 'dash.info_mae'),
      stat(ICON_BAND, 'chip-accent', `${Math.round(s.within20 * 100)}%`, t('log.statWithin'), 'dash.info_within'),
      stat(s.meanSignedPct < 0 ? ICON_DOWN : ICON_UP, 'status-waiting', `<span class="stat-text">${esc(tendency)}</span>`, t('log.statDir'), 'help.direction'),
    ].join('');
  }

  function errorCell(e) {
    const v = variance(e);
    if (!v) return '<td class="num muted">–</td>';
    const cls = Math.abs(v.pct) <= 0.2 ? 'err-ok' : v.pct < 0 ? 'err-under' : 'err-over';
    const word = t(v.pct < 0 ? 'log.wordUnder' : v.pct > 0 ? 'log.wordOver' : 'log.wordExact');
    return `<td class="num ${cls}" title="${Math.abs(v.hours)}h ${word}">${pct(v.pct)}</td>`;
  }

  function statusControl(e, prefix) {
    const st = statusOf(e);
    if (st === 'done') return `<span class="status-pill status-done">${t('status.done')}</span>`;
    return `<label class="sr-only" for="${prefix}-${esc(e.id)}">${esc(t('log.statusFor', { id: e.id }))}</label>
      <select id="${prefix}-${esc(e.id)}" data-status="${esc(e.id)}" class="status-select status-${st}">${OPEN_STATUSES.map((s) => `<option value="${s}"${s === st ? ' selected' : ''}>${t(`status.${s}`)}</option>`).join('')}</select>`;
  }
  const canEditActual = (e) => e.source === 'user' || !e.split;
  const srcLabel = (e) => (e.source === 'sample' ? `${t('log.srcSample')}${e.split ? ` · ${e.split}` : ''}` : t('log.srcUser'));

  function renderBoard() {
    const rows = visible();
    el.board.innerHTML = STATUS_ORDER.map((st) => {
      const all = rows.filter((e) => statusOf(e) === st);
      const shown = st === 'done' ? all.slice(0, BOARD_DONE_LIMIT) : all;
      const cards = shown.map((e) => {
        const v = variance(e);
        const foot = st === 'done' && v
          ? `<span>${e.estimate_hours}h → ${e.actual_hours}h</span><span class="${Math.abs(v.pct) <= 0.2 ? 'err-ok' : v.pct < 0 ? 'err-under' : 'err-over'}">${pct(v.pct)}</span>`
          : `<span>${e.estimate_hours}h</span><span class="muted">${t('dash.age', { d: daysSince(e.created) })}</span>`;
        const drag = st !== 'done';
        return `<li class="card${e.id === highlightId ? ' is-new' : ''}${drag ? ' is-draggable' : ''}"${drag ? ` draggable="true" data-card="${esc(e.id)}"` : ''}>
          <button type="button" class="card-open" data-drawer="${esc(e.id)}" aria-label="${esc(t('log.drawerOpen', { name: e.name }))}"></button>
          <div class="card-top"><span class="card-id">${drag ? `<span class="card-grip" aria-hidden="true">${svg(ICON_GRIP)}</span>` : ''}${esc(e.id)}</span>${e.missing_at_intake.length ? `<span class="chip chip-warn">${t('log.boardMissing', { n: e.missing_at_intake.length })}</span>` : `<span class="chip chip-ok">${t('log.boardComplete')}</span>`}</div>
          <p class="card-name">${esc(e.name)}</p>
          <p class="card-src">${srcLabel(e)}</p>
          <div class="card-foot">${foot}</div>
          ${st === 'done' ? '' : `<div class="card-ctl">${statusControl(e, 'bst')}</div>`}
        </li>`;
      }).join('');
      const more = all.length > shown.length
        ? `<button type="button" class="btn btn-quiet btn-small board-more" data-more="${st}">${t('log.boardShowAll', { n: all.length })}</button>`
        : '';
      return `<section class="col col-${st}" data-col="${st}" aria-labelledby="col-${st}">
        <header class="col-head"><span class="status-dot status-${st}"></span><h3 id="col-${st}">${t(`status.${st}`)}</h3><span class="col-count">${all.length}</span></header>
        ${cards ? `<ul class="cards">${cards}</ul>` : `<p class="col-empty">${t('log.boardEmpty')}</p>`}
        ${more}
      </section>`;
    }).join('');
  }

  function setMode(next) {
    mode = next;
    try { localStorage.setItem(VIEW_KEY, mode); } catch { /* storage blocked */ }
    renderView();
  }

  function renderView() {
    const board = mode === 'board';
    el.board.hidden = !board;
    el.tableWrap.hidden = board;
    el.viewTable.setAttribute('aria-pressed', String(!board));
    el.viewBoard.setAttribute('aria-pressed', String(board));
    el.view.classList.toggle('is-board', board);
    el.boardHint.hidden = !board;
    el.count.textContent = String(visible().length);
    if (board) renderBoard(); else renderTable();
  }

  // ---- Final scope: what the work really involved, recorded when it is done ----
  function scopeControl(f, value, eid) {
    const id = `scope-${eid}-${f.id}`;
    const empty = value === null || value === undefined;
    if (f.kind === 'per_unit' || f.kind === 'multiplier_per_unit') {
      return `<input type="number" id="${id}" data-scope="${f.id}" min="${f.min}" max="${f.max}" step="1" inputmode="numeric" value="${empty ? '' : esc(value)}">`;
    }
    const opts = f.kind === 'flat_if_true'
      ? [['false', t('no')], ['true', t('yes')]]
      : f.options.map((o) => [o.value, optionLabel(f, o)]);
    return `<select id="${id}" data-scope="${f.id}"><option value="">${t('log.scopeChoose')}</option>${opts.map(([val, label]) => `<option value="${esc(val)}"${!empty && String(value) === val ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
  }

  function scopeSection(e) {
    if (!canEditActual(e)) return '';
    const ok = usableForCalibration({ ...e, actual_hours: 1 });
    const draft = confirmDraft(e, rules);
    const fields = rules.factors.map((f) => {
      const wasUnknown = e.stated_factors?.[f.id] === null || e.stated_factors?.[f.id] === undefined;
      return `<div class="scope-field${wasUnknown && !e.confirmed_factors ? ' was-unknown' : ''}" data-scope-field="${f.id}">
        <label for="scope-${esc(e.id)}-${f.id}">${esc(factorLabel(f))}${wasUnknown ? ` <span class="scope-tag">${t('log.scopeWasUnknown')}</span>` : ''}</label>
        ${scopeControl(f, draft[f.id], esc(e.id))}
      </div>`;
    }).join('');
    return `<section class="drawer-sec scope-sec" aria-labelledby="scope-title">
        <h3 id="scope-title">${t('log.scopeTitle')} <span class="chip ${ok ? 'chip-ok' : 'chip-warn'}">${ok ? t('log.scopeConfirmed') : t('log.scopeNot')}</span>${info('help.scope')}</h3>
        <p class="muted scope-note">${t('log.scopeNote')}</p>
        <div class="scope-grid">${fields}</div>
        <p class="log-status is-error scope-error" id="scope-error" role="alert"></p>
        <button type="button" class="btn btn-ghost btn-small" data-scope-save="${esc(e.id)}">${t('log.scopeSave')}</button>
      </section>`;
  }

  function saveScope(id) {
    const entry = entries.find((x) => x.id === id);
    if (!entry) return;
    const raw = {};
    el.drawer.querySelectorAll('[data-scope]').forEach((c) => { raw[c.dataset.scope] = c.value; });
    el.drawer.querySelectorAll('.scope-field.has-error').forEach((n) => n.classList.remove('has-error'));
    const errBox = el.drawer.querySelector('#scope-error');
    try {
      const next = withConfirmed(entry, raw, rules);
      entries = entries.map((x) => (x.id === id ? next : x));
      persist();
      highlightId = id;
      render();
      setStatus(t('log.scopeSaved', { id }));
      el.drawer.querySelector('[data-scope-save]')?.insertAdjacentHTML('afterend', `<span class="scope-ok" role="status">${esc(t('log.scopeSaved', { id }))}</span>`);
    } catch (err) {
      const bad = err.missing || (err.invalid || []).map((x) => x.id);
      bad.forEach((fid) => el.drawer.querySelector(`[data-scope-field="${fid}"]`)?.classList.add('has-error'));
      if (errBox) errBox.textContent = err.missing ? t('log.scopeMissing', { n: err.missing.length }) : t('log.scopeInvalid');
      el.drawer.querySelector(`[data-scope-field="${bad[0]}"] [data-scope]`)?.focus();
    }
  }

  // ---- Detail drawer ----
  function renderDrawer() {
    const e = entries.find((x) => x.id === drawerId);
    if (!e) { closeDrawer(); return; }
    const st = statusOf(e);
    const v = variance(e);
    const idx = STATUS_ORDER.indexOf(st);
    const track = STATUS_ORDER.map((s, i) => `<li class="${i < idx ? 'is-done' : i === idx ? 'is-current' : ''}"><span class="track-dot"></span><span>${t(`status.${s}`)}</span></li>`).join('');
    const kv = (label, value) => `<div class="kv"><dt>${label}</dt><dd>${value}</dd></div>`;
    const err = v ? `<span class="${Math.abs(v.pct) <= 0.2 ? 'err-ok' : v.pct < 0 ? 'err-under' : 'err-over'}">${pct(v.pct)}</span>` : `<span class="muted">–</span>`;
    const missing = e.missing_at_intake.length
      ? `<ul class="chips">${e.missing_at_intake.map((id) => `<li class="chip chip-warn">${esc(labelOf(id))}</li>`).join('')}</ul>`
      : `<p class="muted">${t('log.drawerMissingNone')}</p>`;
    const actualCtl = canEditActual(e)
      ? `<div class="drawer-field"><label for="dact-${esc(e.id)}">${t('log.drawerActualLabel')}</label>
          <input type="number" id="dact-${esc(e.id)}" data-actual="${esc(e.id)}" min="0.5" step="0.5" value="${e.actual_hours ?? ''}" placeholder="${t('log.hoursPh')}"></div>`
      : '';
    el.drawerBody.innerHTML = `
      <header class="drawer-head">
        <div>
          <p class="drawer-meta"><span>${esc(e.id)}</span><span>${srcLabel(e)}</span></p>
          <h2 id="drawer-title">${esc(e.name)}</h2>
        </div>
        <button type="button" class="icon-btn" data-drawer-close aria-label="${t('log.drawerClose')}">${svg(ICON_X)}</button>
      </header>
      <div class="drawer-scroll">
        <section class="drawer-sec">
          <h3>${t('log.drawerProgress')}</h3>
          <ol class="track">${track}</ol>
          <div class="drawer-ctl">
            ${st === 'done' ? '' : `<div class="drawer-field"><span class="drawer-field-label">${t('log.colStatus')}</span>${statusControl(e, 'dst')}</div>`}
            ${actualCtl}
          </div>
        </section>
        <section class="drawer-sec">
          <dl class="kv-grid">
            ${kv(t('log.colEstimate'), `${e.estimate_hours}h <span class="muted">· ${esc(t('log.rulesShort', { v: e.rules_version }))}</span>`)}
            ${kv(t('log.colActual'), e.actual_hours != null ? `${e.actual_hours}h` : `<span class="muted">${t('log.drawerNotYet')}</span>`)}
            ${kv(t('log.colError'), err)}
            ${kv(t('log.colReceived'), esc(e.created || '–'))}
          </dl>
        </section>
        ${st === 'done' ? scopeSection(e) : ''}
        <section class="drawer-sec">
          <h3>${t('log.colMissing')} <span class="col-count">${e.missing_at_intake.length}</span></h3>
          ${missing}
        </section>
        <section class="drawer-sec">
          <h3>${t('log.drawerRequest')}</h3>
          <div class="drawer-text">${esc(e.request_text || '–')}</div>
        </section>
      </div>
      <footer class="drawer-foot">
        <button type="button" class="btn btn-primary" data-open="${esc(e.id)}">${svg(ICON_OPEN)}${t('log.drawerOpenEstimate')}</button>
        <button type="button" class="btn btn-ghost" data-drawer-close>${t('log.drawerClose')}</button>
      </footer>`;
  }

  function openDrawer(id, { focusActual = false } = {}) {
    if (!entries.some((e) => e.id === id)) return;
    if (!drawerId) drawerReturn = document.activeElement;
    drawerId = id;
    renderDrawer();
    el.drawer.hidden = false;
    el.backdrop.hidden = false;
    document.body.classList.add('has-drawer');
    requestAnimationFrame(() => {
      el.drawer.classList.add('is-open');
      el.backdrop.classList.add('is-open');
      const target = focusActual ? document.getElementById(`dact-${id}`) : null;
      (target || el.drawer.querySelector('[data-drawer-close]'))?.focus();
    });
  }

  function closeDrawer() {
    if (!drawerId) return;
    drawerId = null;
    el.drawer.classList.remove('is-open');
    el.backdrop.classList.remove('is-open');
    document.body.classList.remove('has-drawer');
    el.drawer.hidden = true;
    el.backdrop.hidden = true;
    if (drawerReturn && document.contains(drawerReturn)) drawerReturn.focus();
    drawerReturn = null;
  }

  function renderTable() {
    const rows = visible();
    if (rows.length === 0) {
      el.body.innerHTML = `<tr><td colspan="8" class="muted">${t('log.empty')}</td></tr>`;
      return;
    }
    el.body.innerHTML = rows.map((e) => {
      const status = statusControl(e, 'st');
      const actual = canEditActual(e)
        ? `<label class="sr-only" for="act-${esc(e.id)}">${esc(t('log.actualFor', { id: e.id }))}</label>
           <input type="number" id="act-${esc(e.id)}" data-actual="${esc(e.id)}" min="0.5" step="0.5" value="${e.actual_hours ?? ''}" placeholder="${t('log.hoursPh')}">`
        : (e.actual_hours ?? '–');
      const missing = e.missing_at_intake.length
        ? `<span class="chip chip-warn" title="${esc(e.missing_at_intake.map(labelOf).join(', '))}">${t('log.items', { n: e.missing_at_intake.length })}</span>`
        : `<span class="muted">${t('log.none')}</span>`;
      return `<tr class="${e.id === highlightId ? 'is-new' : ''}">
        <td>${esc(e.id)}</td>
        <td class="name"><button type="button" class="link-btn" data-drawer="${esc(e.id)}">${esc(e.name)}</button><span class="src">${srcLabel(e)} · <span class="nowrap">${esc(e.created || '–')}</span></span></td>
        <td>${status}</td>
        <td class="num">${e.estimate_hours}h<span class="src">${esc(t('log.rulesShort', { v: e.rules_version }))}</span></td>
        <td class="num">${actual}</td>
        ${errorCell(e)}
        <td>${missing}</td>
        <td><button type="button" class="btn btn-ghost btn-small" data-open="${esc(e.id)}">${t('log.openBtn')}</button></td>
      </tr>`;
    }).join('');
  }

  function render() {
    renderSummary();
    renderView();
    if (drawerId) renderDrawer();
    onChange(entries);
  }

  // Save the current estimate.
  el.save.addEventListener('click', () => {
    const { name, requestText, inputs, result, savedId } = getCurrent();
    if (!result || !result.ok) {
      el.saveStatus.textContent = t('log.fixFirst');
      return;
    }
    if (savedId && entries.some((e) => e.id === savedId)) {
      el.saveStatus.textContent = t('log.alreadySaved', { id: savedId });
      return;
    }
    const entry = makeEntry({ entries, name, requestText, inputs, result, today: today() });
    entries = [...entries, entry];
    highlightId = entry.id;
    persist();
    el.filter.value = 'all';
    el.search.value = '';
    render();
    el.saveStatus.innerHTML = t('log.saved', { id: esc(entry.id), h: entry.estimate_hours });
    onSaved(entry);
  });

  function changeStatus(id, status) {
    entries = entries.map((e) => (e.id === id ? withStatus(e, status) : e));
    persist();
    highlightId = id;
    render();
  }

  // Status and actual hours, from the table, the board or the drawer.
  const onFieldChange = (ev) => {
    const sel = ev.target.closest('[data-status]');
    if (sel) {
      const focusId = sel.id;
      changeStatus(sel.dataset.status, sel.value);
      document.getElementById(focusId)?.focus();
      return;
    }
    const input = ev.target.closest('[data-actual]');
    if (!input) return;
    const id = input.dataset.actual;
    const entry = entries.find((e) => e.id === id);
    const value = input.value.trim();
    // A value far from the estimate is usually a typo (10 typed as 100), and one typo skews every accuracy figure.
    const x = entry && value !== '' && Number(value) !== entry.actual_hours ? unusualActual(entry.estimate_hours, value) : null;
    if (x && !window.confirm(t('log.confirmUnusual', { id, a: Number(value), e: entry.estimate_hours, x }))) {
      input.value = entry.actual_hours ?? '';
      setStatus(t('log.unusualKept', { id }));
      return;
    }
    try {
      entries = entries.map((e) => (e.id === id ? withActual(e, value, today()) : e));
      persist();
      const saved = entries.find((e) => e.id === id);
      setStatus(saved.actual_hours > 0 && !usableForCalibration(saved) ? t('log.scopeNext', { id }) : '');
      highlightId = id;
      const focusId = input.id;
      render();
      document.getElementById(focusId)?.focus();
    } catch (err) {
      input.value = entry?.actual_hours ?? '';
      setStatus(`${id}: ${err.message}`, true);
      if (drawerId) el.drawerBody.querySelector('.drawer-ctl')?.insertAdjacentHTML('beforeend', `<p class="log-status is-error">${esc(err.message)}</p>`);
    }
  };
  el.view.addEventListener('change', onFieldChange);
  el.drawer.addEventListener('change', onFieldChange);

  const onClick = (ev) => {
    const scopeBtn = ev.target.closest('[data-scope-save]');
    if (scopeBtn) { saveScope(scopeBtn.dataset.scopeSave); return; }
    const drawerBtn = ev.target.closest('[data-drawer]');
    if (drawerBtn) { openDrawer(drawerBtn.dataset.drawer); return; }
    if (ev.target.closest('[data-drawer-close]')) { closeDrawer(); return; }
    const more = ev.target.closest('[data-more]');
    if (more) { el.filter.value = more.dataset.more; setMode('table'); return; }
    const btn = ev.target.closest('[data-open]');
    if (!btn) return;
    const entry = entries.find((e) => e.id === btn.dataset.open);
    if (entry) {
      closeDrawer();
      loadIntoForm(entry);
      el.saveStatus.textContent = t('log.loaded', { id: entry.id });
    }
  };
  el.view.addEventListener('click', onClick);
  el.drawer.addEventListener('click', onClick);
  el.backdrop.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (ev) => {
    if (!drawerId) return;
    if (ev.key === 'Escape' && !ev.target.closest?.('details.info[open]')) { closeDrawer(); return; }
    if (ev.key !== 'Tab') return;
    // Keep keyboard focus inside the open drawer.
    const items = [...el.drawer.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { last.focus(); ev.preventDefault(); }
    else if (!ev.shiftKey && document.activeElement === last) { first.focus(); ev.preventDefault(); }
  });

  // Drag a board card to another column. Done needs actual hours, so dropping there opens the drawer on that field.
  let dragId = null;
  const clearDrop = () => el.board.querySelectorAll('.col.is-drop').forEach((c) => c.classList.remove('is-drop'));
  el.board.addEventListener('dragstart', (ev) => {
    const card = ev.target.closest?.('[data-card]');
    if (!card) return;
    dragId = card.dataset.card;
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', dragId);
    requestAnimationFrame(() => card.classList.add('is-dragging'));
  });
  el.board.addEventListener('dragend', () => {
    dragId = null;
    clearDrop();
    el.board.querySelectorAll('.is-dragging').forEach((c) => c.classList.remove('is-dragging'));
  });
  el.board.addEventListener('dragover', (ev) => {
    const col = ev.target.closest?.('[data-col]');
    if (!dragId || !col) return;
    const entry = entries.find((e) => e.id === dragId);
    if (!entry || statusOf(entry) === col.dataset.col) { clearDrop(); return; }
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    if (!col.classList.contains('is-drop')) { clearDrop(); col.classList.add('is-drop'); }
  });
  el.board.addEventListener('dragleave', (ev) => {
    const col = ev.target.closest?.('[data-col]');
    if (col && !col.contains(ev.relatedTarget)) col.classList.remove('is-drop');
  });
  el.board.addEventListener('drop', (ev) => {
    const col = ev.target.closest?.('[data-col]');
    const id = dragId || ev.dataTransfer.getData('text/plain');
    clearDrop();
    if (!col || !id) return;
    ev.preventDefault();
    const entry = entries.find((e) => e.id === id);
    const to = col.dataset.col;
    if (!entry || statusOf(entry) === to) return;
    if (to === 'done') {
      if (canEditActual(entry)) { setStatus(t('log.dropDone', { id })); openDrawer(id, { focusActual: true }); }
      return;
    }
    changeStatus(id, to);
    setStatus(t('log.moved', { id, s: t(`status.${to}`) }));
  });

  el.viewTable.addEventListener('click', () => setMode('table'));
  el.viewBoard.addEventListener('click', () => setMode('board'));
  el.filter.addEventListener('change', renderView);
  el.search.addEventListener('input', renderView);

  el.exportBtn.addEventListener('click', () => {
    const blob = new Blob([toCsv(entries, factorIds)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `estimate-log-${today()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatus(t('log.exported', { n: entries.length }));
  });

  el.importInput.addEventListener('change', async () => {
    const file = el.importInput.files[0];
    el.importInput.value = '';
    if (!file) return;
    try {
      const incoming = fromCsv(await file.text(), factorIds);
      const before = new Set(entries.map((e) => e.id));
      entries = mergeEntries(entries, incoming);
      persist();
      render();
      const replaced = incoming.filter((e) => before.has(e.id)).length;
      setStatus(t('log.imported', { n: incoming.length, file: file.name, fresh: incoming.length - replaced, replaced }));
    } catch (err) {
      setStatus(t('log.importFailed', { msg: err.message }), true);
    }
  });

  el.resetBtn.addEventListener('click', () => {
    const own = entries.filter((e) => e.source !== 'sample').length;
    const msg = own ? t('log.confirmResetOwn', { n: own }) : t('log.confirmReset');
    if (!window.confirm(msg)) return;
    entries = [...sampleEntries];
    highlightId = null;
    persist();
    render();
    setStatus(t('log.resetDone'));
  });

  if (!storageOk) setStatus(t('log.storageBlocked'), true);
  render();
  return {
    getEntries: () => entries,
    getEntry: (id) => entries.find((e) => e.id === id),
    setStatus: changeStatus,
    // Show the list filtered by status, optionally focusing one row's actual-hours box.
    show(filter = 'all', focusId = null) {
      el.filter.value = filter;
      el.search.value = '';
      highlightId = focusId;
      renderView();
      if (focusId) openDrawer(focusId, { focusActual: true });
    },
    search(q) {
      el.search.value = q;
      el.filter.value = 'all';
      renderView();
    },
    openDrawer,
    // language changed: redraw text, clear old status lines
    refresh() {
      setStatus('');
      renderSummary();
      renderView();
      if (drawerId) renderDrawer();
    },
  };
}
