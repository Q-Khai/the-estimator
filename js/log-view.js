// Estimate log panel: renders the log, saves entries, records actuals, CSV in/out.
// Entries live in localStorage in this browser only; nothing is sent anywhere.

import {
  entriesFromSamples, makeEntry, withActual, variance, summarize, toCsv, fromCsv, mergeEntries,
} from './log.js';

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
  const labelOf = Object.fromEntries(rules.factors.map((f) => [f.id, f.label]));

  let sampleEntries = [];
  try {
    const res = await fetch(SAMPLES_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    sampleEntries = entriesFromSamples((await res.json()).records);
  } catch (err) {
    setStatus(`Could not load the sample data (${err.message}). The log starts empty.`, true);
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
      setStatus('This browser is not keeping the log (storage is blocked or full). Export to CSV to keep your work.', true);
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
      el.summary.innerHTML = `<p class="log-note">No completed estimates yet. Enter actual hours to start measuring accuracy.</p>`;
      return;
    }
    const tendency = Math.abs(s.meanSignedPct) < 0.03 ? 'No clear lean'
      : s.meanSignedPct < 0 ? `Under by ${Math.abs(s.meanSignedPct * 100).toFixed(0)}% on average`
        : `Over by ${(s.meanSignedPct * 100).toFixed(0)}% on average`;
    const hasSamples = entries.some((e) => e.source === 'sample' && e.actual_hours != null);
    el.summary.innerHTML = `
      <div class="stat"><div class="stat-value">${s.count}<span class="muted"> / ${s.total}</span></div><div class="stat-label">entries with actual hours</div></div>
      <div class="stat"><div class="stat-value">${(s.meanAbsPct * 100).toFixed(1)}%</div><div class="stat-label">mean absolute error</div></div>
      <div class="stat"><div class="stat-value">${Math.round(s.within20 * 100)}%</div><div class="stat-label">within ±20% of actual</div></div>
      <div class="stat"><div class="stat-value stat-text">${esc(tendency)}</div><div class="stat-label">direction of error</div></div>
      ${hasSamples ? '<p class="log-note">Figures include simulated sample records. They show how the measurement works; they are not real results.</p>' : ''}`;
  }

  function errorCell(e) {
    const v = variance(e);
    if (!v) return '<td class="num muted">–</td>';
    const cls = Math.abs(v.pct) <= 0.2 ? 'err-ok' : v.pct < 0 ? 'err-under' : 'err-over';
    const word = v.pct < 0 ? 'under' : v.pct > 0 ? 'over' : 'exact';
    return `<td class="num ${cls}" title="${Math.abs(v.hours)}h ${word}">${pct(v.pct)}</td>`;
  }

  function renderTable() {
    const rows = visible();
    if (rows.length === 0) {
      el.body.innerHTML = `<tr><td colspan="9" class="muted">Nothing to show for this filter.</td></tr>`;
      return;
    }
    el.body.innerHTML = rows.map((e) => {
      const actual = e.source === 'user'
        ? `<label class="sr-only" for="act-${esc(e.id)}">Actual hours for ${esc(e.id)}</label>
           <input type="number" id="act-${esc(e.id)}" data-actual="${esc(e.id)}" min="0.5" step="0.5" value="${e.actual_hours ?? ''}" placeholder="hours">`
        : (e.actual_hours ?? '–');
      const missing = e.missing_at_intake.length
        ? `<span class="missing" title="${esc(e.missing_at_intake.map((id) => labelOf[id] || id).join(', '))}">${e.missing_at_intake.length} item${e.missing_at_intake.length > 1 ? 's' : ''}</span>`
        : '<span class="muted">none</span>';
      return `<tr class="${e.id === highlightId ? 'is-new' : ''}">
        <td>${esc(e.id)}</td>
        <td class="name">${esc(e.name)}<span class="src">${e.source === 'sample' ? `Simulated sample${e.split ? ` · ${e.split}` : ''}` : 'Saved in this browser'}</span></td>
        <td>${esc(e.created || '–')}</td>
        <td>${esc(e.rules_version)}</td>
        <td class="num">${e.estimate_hours}h</td>
        <td class="num">${actual}</td>
        ${errorCell(e)}
        <td>${missing}</td>
        <td><button type="button" class="btn btn-ghost btn-small" data-open="${esc(e.id)}">Open</button></td>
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
      el.saveStatus.textContent = 'Fix the highlighted factors first.';
      return;
    }
    const entry = makeEntry({ entries, name, requestText, inputs, result, today: today() });
    entries = [...entries, entry];
    highlightId = entry.id;
    persist();
    el.filter.value = 'all';
    render();
    el.saveStatus.innerHTML = `Saved as ${esc(entry.id)} (${entry.estimate_hours}h). <a href="#log">View in log</a>`;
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
      el.saveStatus.textContent = `Loaded ${entry.id}. Saving creates a new entry.`;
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
    setStatus(`Exported ${entries.length} entries.`);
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
      setStatus(`Imported ${incoming.length} entries from ${file.name} (${incoming.length - replaced} new, ${replaced} replaced).`);
    } catch (err) {
      setStatus(`Import failed: ${err.message} Nothing was changed.`, true);
    }
  });

  el.resetBtn.addEventListener('click', () => {
    const own = entries.filter((e) => e.source !== 'sample').length;
    const msg = own
      ? `Reset the log? This removes ${own} estimate${own > 1 ? 's' : ''} saved in this browser. Export to CSV first if you want to keep them.`
      : 'Reset the log to the 30 simulated sample records?';
    if (!window.confirm(msg)) return;
    entries = [...sampleEntries];
    highlightId = null;
    persist();
    render();
    setStatus('Log reset to the simulated sample data.');
  });

  if (!storageOk) setStatus('This browser is not keeping the log between visits (storage is blocked). Export to CSV to keep your work.', true);
  render();
  return { getEntries: () => entries };
}
