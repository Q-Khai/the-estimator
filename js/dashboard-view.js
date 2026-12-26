// Dashboard: where the work stands, how accurate the estimates have been, and what needs
// doing next. Everything is computed from the estimate log in this browser.

import { statusOf, summarize } from './log.js';
import { evaluate, splitForCalibration } from './calibrate.js';
import { trendFigure } from './trend-chart.js';
import { info } from './info.js';
import { t } from './i18n.js';

const GUIDE_KEY = 'estimator.guide.hidden.v1';
const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  estimated: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  waiting: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  in_progress: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
  done: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8"/>',
  mae: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8"/>',
  within: '<path d="M4 18h16"/><path d="M7 18V9M12 18V5M17 18v-6"/>',
  rules: '<path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 3 5-6"/>',
};
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct0 = (x) => `${Math.round(x * 100)}%`;
const daysSince = (date) => Math.max(0, Math.round((Date.now() - new Date(`${date}T00:00:00`).getTime()) / 86400000));

const NEXT = {
  estimated: { action: 'dash.actSend', to: 'waiting', hint: 'dash.hintEstimated' },
  waiting: { action: 'dash.actConfirmed', to: 'in_progress', hint: 'dash.hintWaiting' },
  in_progress: { action: 'dash.actActual', to: null, hint: 'dash.hintProgress' },
};

export function initDashboard({ getEntries, getVersions, getActive, setStatus, openEntry, goRequests, newEstimate, trySample, openHelp }) {
  const root = document.getElementById('dashboard-root');
  let guideHidden = false;
  try { guideHidden = localStorage.getItem(GUIDE_KEY) === '1'; } catch { /* storage blocked */ }

  function guide() {
    if (guideHidden) return '';
    const steps = [1, 2, 3, 4].map((n) => `<li><span class="guide-num">${n}</span><div><strong>${t(`dash.g${n}Title`)}</strong><p>${t(`dash.g${n}Text`)}</p></div></li>`).join('');
    return `
      <section class="panel guide" aria-labelledby="guide-title">
        <header class="panel-head">
          <h3 id="guide-title">${t('dash.guideTitle')}</h3>
          <button type="button" class="btn btn-quiet btn-small" data-dash="hide-guide">${t('dash.guideHide')}</button>
        </header>
        <div class="panel-body">
          <p class="intro">${t('dash.guideIntro')}</p>
          <ol class="guide-steps">${steps}</ol>
          <div class="guide-actions">
            <button type="button" class="btn btn-primary" data-dash="new">${t('dash.newEstimate')}</button>
            <button type="button" class="btn btn-ghost" data-dash="sample">${t('dash.trySample')}</button>
            <button type="button" class="btn btn-quiet" data-dash="help">${t('dash.openHelp')}</button>
          </div>
        </div>
      </section>`;
  }

  function pipeline(entries) {
    const count = (s) => entries.filter((e) => statusOf(e) === s).length;
    return ['estimated', 'waiting', 'in_progress', 'done'].map((s) => `
      <div class="kpi kpi-status kpi-${s}">
        <div class="kpi-head"><span class="kpi-chip status-${s}">${svg(ICONS[s])}</span><span class="kpi-label">${t(`status.${s}`)}</span>${info(`dash.info_${s}`)}</div>
        <button type="button" class="kpi-value kpi-link" data-dash="filter" data-filter="${s}" aria-label="${esc(t('dash.showList', { status: t(`status.${s}`) }))}">${count(s)}</button>
        <p class="kpi-note">${t(`dash.note_${s}`)}</p>
      </div>`).join('');
  }

  function accuracy(entries) {
    const s = summarize(entries);
    if (!s.count) return `<p class="muted">${t('log.noneDone')}</p>`;
    const versions = getVersions();
    const active = getActive();
    const baseline = versions[0];
    const { holdout } = splitForCalibration(entries);
    const now = evaluate(active, holdout, 'intake');
    const before = evaluate(baseline, holdout, 'intake');
    const lean = Math.abs(s.meanSignedPct) < 0.03 ? t('log.noLean')
      : t(s.meanSignedPct < 0 ? 'log.under' : 'log.over', { p: Math.abs(s.meanSignedPct * 100).toFixed(0) });
    const rulesCard = now.count
      ? `<div class="kpi">
          <div class="kpi-head"><span class="kpi-chip chip-accent">${svg(ICONS.rules)}</span><span class="kpi-label">${t('dash.rulesLabel', { v: active.version })}</span>${info('dash.info_rules')}</div>
          <div class="kpi-value">${pct0(now.meanAbsPct)}</div>
          <p class="kpi-note">${active.version !== baseline.version && before.count
            ? t('dash.rulesNote', { v: active.version, base: baseline.version, before: pct0(before.meanAbsPct), after: pct0(now.meanAbsPct) })
            : t('dash.rulesNoteBase', { n: holdout.length })}</p>
        </div>`
      : '';
    return `
      <div class="kpi">
        <div class="kpi-head"><span class="kpi-chip chip-accent">${svg(ICONS.mae)}</span><span class="kpi-label">${t('dash.maeLabel')}</span>${info('dash.info_mae')}</div>
        <div class="kpi-value">${pct0(s.meanAbsPct)}</div>
        <p class="kpi-note">${t('dash.maeNote', { n: s.count, lean: esc(lean) })}</p>
      </div>
      <div class="kpi">
        <div class="kpi-head"><span class="kpi-chip chip-accent">${svg(ICONS.within)}</span><span class="kpi-label">${t('dash.withinLabel')}</span>${info('dash.info_within')}</div>
        <div class="kpi-value">${pct0(s.within20)}</div>
        <p class="kpi-note">${t('dash.withinNote', { k: Math.round(s.within20 * s.count), n: s.count })}</p>
      </div>
      ${rulesCard}`;
  }

  function attention(entries) {
    const order = { estimated: 0, waiting: 1, in_progress: 2 };
    const open = entries.filter((e) => statusOf(e) !== 'done')
      .sort((a, b) => order[statusOf(a)] - order[statusOf(b)] || String(a.created).localeCompare(String(b.created)));
    if (!open.length) return `<p class="muted">${t('dash.nothingOpen')}</p>`;
    return `<ul class="todo">${open.slice(0, 8).map((e) => {
      const s = statusOf(e);
      const next = NEXT[s];
      return `<li>
        <div class="todo-main">
          <div class="todo-title"><span class="status-pill status-${s}">${t(`status.${s}`)}</span><span class="todo-name">${esc(e.name)}</span><span class="muted todo-id">${esc(e.id)}</span></div>
          <p class="todo-hint">${t(next.hint)} · ${e.estimate_hours}h · ${t('dash.age', { d: daysSince(e.created) })}</p>
        </div>
        <div class="todo-actions">
          <button type="button" class="btn btn-ghost btn-small" data-dash="open" data-id="${esc(e.id)}">${t('log.openBtn')}</button>
          <button type="button" class="btn btn-primary btn-small" data-dash="${next.to ? 'advance' : 'actual'}" data-id="${esc(e.id)}"${next.to ? ` data-to="${next.to}"` : ''}>${t(next.action)}</button>
        </div>
      </li>`;
    }).join('')}</ul>`;
  }

  function render() {
    const entries = getEntries();
    const chart = trendFigure({ versions: getVersions(), entries, active: getActive().version, title: false, note: false });
    root.innerHTML = `
      <header class="page-head">
        <div>
          <h2>${t('dash.title')}</h2>
          <p class="muted">${t('dash.subtitle')}</p>
        </div>
      </header>
      ${guide()}
      <section aria-labelledby="pipe-title">
        <h3 class="section-title" id="pipe-title">${t('dash.pipeTitle')}</h3>
        <div class="kpi-grid kpi-grid-4">${pipeline(entries)}</div>
      </section>
      <div class="dash-columns">
        <section class="panel" aria-labelledby="todo-title">
          <header class="panel-head"><h3 id="todo-title">${t('dash.todoTitle')}</h3>
            <button type="button" class="btn btn-quiet btn-small" data-dash="filter" data-filter="all">${t('dash.allRequests')}</button></header>
          <div class="panel-body">${attention(entries)}</div>
        </section>
        <section class="panel" aria-labelledby="acc-title">
          <header class="panel-head"><h3 id="acc-title">${t('dash.accTitle')}</h3>
            <a class="btn btn-quiet btn-small" href="#improve">${t('dash.toRules')}</a></header>
          <div class="panel-body">
            <div class="kpi-grid kpi-grid-3">${accuracy(entries)}</div>
            ${chart ? `<div class="dash-chart"><div class="chart-label">${t('cal.trendTitle')}${info('help.trend')}</div>${chart}</div>` : ''}
          </div>
        </section>
      </div>
      ${guideHidden ? `<p class="guide-show"><button type="button" class="btn btn-quiet btn-small" data-dash="show-guide">${t('dash.guideShow')}</button></p>` : ''}`;
  }

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dash]');
    if (!btn) return;
    const act = btn.dataset.dash;
    if (act === 'new') newEstimate();
    else if (act === 'sample') trySample();
    else if (act === 'help') openHelp();
    else if (act === 'filter') goRequests(btn.dataset.filter);
    else if (act === 'open') openEntry(btn.dataset.id);
    else if (act === 'advance') setStatus(btn.dataset.id, btn.dataset.to);
    else if (act === 'actual') goRequests('in_progress', btn.dataset.id);
    else if (act === 'hide-guide' || act === 'show-guide') {
      guideHidden = act === 'hide-guide';
      try { localStorage.setItem(GUIDE_KEY, guideHidden ? '1' : '0'); } catch { /* storage blocked */ }
      render();
    }
  });

  render();
  return { refresh: render };
}
