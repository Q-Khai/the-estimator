// Estimate log panel: renders the log, saves entries, records actuals, CSV in/out.
// Entries live in localStorage in this browser only; nothing is sent anywhere.

import {
  entriesFromSamples, makeEntry, withActual, variance, summarize, toCsv, fromCsv, mergeEntries,
} from './log.js';
import { t, factorLabel } from './i18n.js';

const STORAGE_KEY = 'estimator.log.v1';
const SAMPLES_URL = 'data/samples.json';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (p) => `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p * 100).toFixed(0)}%`;
const today = () => new Date().toISOString().slice(0, 10);

export async function initLog({ rules, getCurrent, loadIntoForm, onChange = () => {} }) {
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
  };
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
  } catch (err) {
    setStatus(t('log.samplesFailed', { msg: err.message }), true);
  }

  let storageOk = true;
  let entries = load();
  let highlightId = null;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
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
    const list = entries.filter((e) =>
      f === 'all' ? true : f === 'open' ? e.actual_hours == null : e.source === f);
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
    const hasSamples = entries.some((e) => e.source === 'sample' && e.actual_hours != null);
    el.summary.innerHTML = `
      <div class="stat"><div class="stat-value">${s.count}<span class="muted"> / ${s.total}</span></div><div class="stat-label">${t('log.statCount')}</div></div>
      <div class="stat"><div class="stat-value">${(s.meanAbsPct * 100).toFixed(1)}%</div><div class="stat-label">${t('log.statMae')}</div></div>
      <div class="stat"><div class="stat-value">${Math.round(s.within20 * 100)}%</div><div class="stat-label">${t('log.statWithin')}</div></div>
      <div class="stat"><div class="stat-value stat-text">${esc(tendency)}</div><div class="stat-label">${t('log.statDir')}</div></div>
      ${hasSamples ? `<p class="log-note">${t('log.sampleNote')}</p>` : ''}`;
  }

  function errorCell(e) {
    const v = variance(e);
    if (!v) return '<td class="num muted">–</td>';
    const cls = Math.abs(v.pct) <= 0.2 ? 'err-ok' : v.pct < 0 ? 'err-under' : 'err-over';
    const word = t(v.pct < 0 ? 'log.wordUnder' : v.pct > 0 ? 'log.wordOver' : 'log.wordExact');
    return `<td class="num ${cls}" title="${Math.abs(v.hours)}h ${word}">${pct(v.pct)}</td>`;
  }

  function renderTable() {
    const rows = visible();
    if (rows.length === 0) {
      el.body.innerHTML = `<tr><td colspan="9" class="muted">${t('log.empty')}</td></tr>`;
      return;
    }
    el.body.innerHTML = rows.map((e) => {
      const actual = e.source === 'user'
        ? `<label class="sr-only" for="act-${esc(e.id)}">${esc(t('log.actualFor', { id: e.id }))}</label>
           <input type="number" id="act-${esc(e.id)}" data-actual="${esc(e.id)}" min="0.5" step="0.5" value="${e.actual_hours ?? ''}" placeholder="${t('log.hoursPh')}">`
        : (e.actual_hours ?? '–');
      const missing = e.missing_at_intake.length
        ? `<span class="missing" title="${esc(e.missing_at_intake.map(labelOf).join(', '))}">${t('log.items', { n: e.missing_at_intake.length })}</span>`
        : `<span class="muted">${t('log.none')}</span>`;
      return `<tr class="${e.id === highlightId ? 'is-new' : ''}">
        <td>${esc(e.id)}</td>
        <td class="name">${esc(e.name)}<span class="src">${e.source === 'sample' ? `${t('log.srcSample')}${e.split ? ` · ${e.split}` : ''}` : t('log.srcUser')}</span></td>
        <td>${esc(e.created || '–')}</td>
        <td>${esc(e.rules_version)}</td>
        <td class="num">${e.estimate_hours}h</td>
        <td class="num">${actual}</td>
        ${errorCell(e)}
        <td>${missing}</td>
        <td><button type="button" class="btn btn-ghost btn-small" data-open="${esc(e.id)}">${t('log.openBtn')}</button></td>
      </tr>`;
    }).join('');
  }

  function render() {
    renderSummary();
    renderTable();
    onChange(entries);
  }

  // Save the current estimate.
  el.save.addEventListener('click', () => {
    const { name, requestText, inputs, result } = getCurrent();
    if (!result || !result.ok) {
      el.saveStatus.textContent = t('log.fixFirst');
      return;
    }
    const entry = makeEntry({ entries, name, requestText, inputs, result, today: today() });
    entries = [...entries, entry];
    highlightId = entry.id;
    persist();
    el.filter.value = 'all';
    render();
    el.saveStatus.innerHTML = t('log.saved', { id: esc(entry.id), h: entry.estimate_hours });
  });

  // Actual hours for user entries.
  el.body.addEventListener('change', (ev) => {
    const input = ev.target.closest('[data-actual]');
    if (!input) return;
    const id = input.dataset.actual;
    try {
      entries = entries.map((e) => (e.id === id ? withActual(e, input.value.trim(), today()) : e));
      persist();
      setStatus('');
      highlightId = id;
      render();
      document.getElementById(`act-${id}`)?.focus();
    } catch (err) {
      setStatus(`${id}: ${err.message}`, true);
    }
  });

  el.body.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-open]');
    if (!btn) return;
    const entry = entries.find((e) => e.id === btn.dataset.open);
    if (entry) {
      loadIntoForm(entry);
      el.saveStatus.textContent = t('log.loaded', { id: entry.id });
    }
  });

  el.filter.addEventListener('change', renderTable);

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
    // language changed: redraw text, clear old status lines
    refresh() {
      setStatus('');
      renderSummary();
      renderTable();
    },
  };
}
