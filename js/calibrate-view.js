// "Improve the rules" panel: measure each rules version on held-out records,
// suggest new weights from the log, and let a person approve or discard them.

import { suggestRules, evaluate, splitForCalibration, hasNewTrainingData, usableForCalibration } from './calibrate.js';
import { trendFigure } from './trend-chart.js';
import { variance } from './log.js';
import { t, factorLabel, baseLabel } from './i18n.js';
import { info } from './info.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => (x == null || Number.isNaN(x) ? '–' : `${(x * 100).toFixed(1)}%`);
const signed = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const versionNumber = (v) => Number(String(v).replace(/\D/g, '')) || 0;

export function initCalibration({ getEntries, getVersions, getActive, onApprove, onDelete }) {
  const el = {
    versions: document.getElementById('cal-versions'),
    gap: document.getElementById('cal-gap'),
    trend: document.getElementById('cal-trend'),
    btn: document.getElementById('cal-suggest'),
    result: document.getElementById('cal-result'),
    pending: document.getElementById('cal-pending'),
  };
  let proposal = null;
  let approvedMsg = '';
  let approvedVersion = null;
  const changeLabel = (c, rules) => {
    if (c.key === 'base') return baseLabel(rules);
    const f = rules.factors.find((x) => x.id === c.key);
    return f ? factorLabel(f) : c.label;
  };

  function renderVersions() {
    const { holdout } = splitForCalibration(getEntries());
    const active = getActive().version;
    if (!holdout.length) {
      el.versions.innerHTML = `<p class="muted">${t('cal.noHoldout')}</p>`;
      return;
    }
    const rows = getVersions().map((r) => {
      const intake = evaluate(r, holdout, 'intake');
      const conf = evaluate(r, holdout, 'confirmed');
      return `<tr class="${r.version === active ? 'is-active' : ''}">
        <th scope="row">${esc(r.version)}${r.version === active ? ` <span class="tag tag-ok">${t('cal.active')}</span>` : ''}
          <span class="detail">${esc(t(r.source === 'browser' ? 'cal.srcBrowser' : r.status === 'baseline' ? 'cal.srcBaseline' : 'cal.srcShipped'))}${r.based_on ? esc(t('cal.from', { v: r.based_on })) : ''}</span></th>
        <td class="num">${pct(intake.meanAbsPct)}</td>
        <td class="num">${pct(conf.meanAbsPct)}</td>
        <td class="num">${intake.count ? `${Math.round(intake.within20 * 100)}%` : '–'}</td>
        <td>${r.source === 'browser' ? `<button type="button" class="btn btn-ghost btn-small" data-delete="${esc(r.version)}">${t('cal.delete')}</button>` : ''}</td>
      </tr>`;
    }).join('');
    el.versions.innerHTML = `
      <div class="table-scroll"><table class="cal-table">
        <caption>${t('cal.caption', { n: holdout.length })}${info('help.holdout')}</caption>
        <thead><tr><th scope="col">${t('cal.colRules')}</th><th scope="col" class="num">${t('cal.colIntake')}</th><th scope="col" class="num">${t('cal.colConfirmed')}</th><th scope="col" class="num">${t('cal.colWithin')}</th><th scope="col"><span class="sr-only">${t('log.colActions')}</span></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
  }

  function renderTrend() {
    el.trend.innerHTML = trendFigure({ versions: getVersions(), entries: getEntries(), active: getActive().version, help: info('help.trend') });
  }

  // How much of the error comes from starting with incomplete information.
  function renderGap() {
    const entries = getEntries();
    const { holdout } = splitForCalibration(entries);
    const active = getActive();
    const intake = evaluate(active, holdout, 'intake');
    const conf = evaluate(active, holdout, 'confirmed');
    const done = entries.filter((e) => variance(e));
    const complete = done.filter((e) => e.missing_at_intake.length === 0);
    const partial = done.filter((e) => e.missing_at_intake.length > 0);
    const mae = (list) => list.reduce((s, e) => s + Math.abs(variance(e).pct), 0) / list.length;
    const stats = [];
    if (intake.count && conf.count) {
      stats.push(`<div class="stat"><div class="stat-value">${pct(intake.meanAbsPct)} → ${pct(conf.meanAbsPct)}</div><div class="stat-label">${esc(t('cal.gapIntake', { v: active.version }))}</div></div>`);
    }
    if (complete.length && partial.length) {
      stats.push(`<div class="stat"><div class="stat-value">${pct(mae(complete))} vs ${pct(mae(partial))}</div><div class="stat-label">${t('cal.gapLogged', { a: complete.length, b: partial.length })}</div></div>`);
    }
    if (!stats.length) { el.gap.innerHTML = ''; return; }
    el.gap.innerHTML = `
      <h3 class="cal-subhead">${t('cal.gapTitle')}${info('help.gap')}</h3>
      <div class="gap-grid">${stats.join('')}</div>
      <p class="log-note">${t('cal.gapNote')}</p>`;
  }

  function renderProposal() {
    if (!proposal) { el.result.innerHTML = approvedMsg; return; }
    if (proposal.error) {
      el.result.innerHTML = `<p class="notice">${esc(proposal.error)}</p>`;
      return;
    }
    const { rules, changes, trainedOn, base } = proposal;
    const { holdout } = splitForCalibration(getEntries());
    const before = evaluate(base, holdout, 'intake');
    const after = evaluate(rules, holdout, 'intake');
    const beforeC = evaluate(base, holdout, 'confirmed');
    const afterC = evaluate(rules, holdout, 'confirmed');
    const better = holdout.length && after.meanAbsPct < before.meanAbsPct;
    const changeRows = changes.length
      ? changes.map((c) => `<tr><th scope="row">${esc(changeLabel(c, base))}</th><td class="num">${c.from}</td><td class="num">${c.to}</td><td class="num">${c.pct == null ? t('cal.new') : signed(c.pct)}</td></tr>`).join('')
      : `<tr><td colspan="4" class="muted">${t('cal.noChange')}</td></tr>`;
    el.result.innerHTML = `
      <div class="proposal">
        <h3>${esc(t('cal.suggested', { v: rules.version, base: base.version }))}</h3>
        <p class="muted">${esc(t('cal.fitted', { n: trainedOn.length, list: trainedOn.slice(0, 3).join(', ') + (trainedOn.length > 3 ? ', …' : '') }))}</p>
        <div class="table-scroll">
          <table class="cal-table">
            <caption>${t('cal.changes')}</caption>
            <thead><tr><th scope="col">${t('cal.colRule')}</th><th scope="col" class="num">${esc(base.version)}</th><th scope="col" class="num">${t('cal.colSuggested')}</th><th scope="col" class="num">${t('cal.colChange')}</th></tr></thead>
            <tbody>${changeRows}</tbody>
          </table>
        </div>
        ${holdout.length ? `
        <div class="table-scroll"><table class="cal-table">
          <caption>${t('cal.check', { n: holdout.length })}</caption>
          <thead><tr><th scope="col">${t('cal.colMae')}</th><th scope="col" class="num">${esc(base.version)}</th><th scope="col" class="num">${t('cal.colSuggested')}</th></tr></thead>
          <tbody>
            <tr><th scope="row">${t('cal.atIntake')}</th><td class="num">${pct(before.meanAbsPct)}</td><td class="num">${pct(after.meanAbsPct)}</td></tr>
            <tr><th scope="row">${t('cal.withConfirmed')}</th><td class="num">${pct(beforeC.meanAbsPct)}</td><td class="num">${pct(afterC.meanAbsPct)}</td></tr>
          </tbody>
        </table></div>` : ''}
        <p class="${better ? 'all-known' : 'notice'}">${better
          ? t('cal.better')
          : holdout.length ? t('cal.notBetter') : t('cal.noCheck')}</p>
        <div class="proposal-actions">
          <button type="button" class="btn btn-primary" id="cal-approve">${esc(t('cal.approve', { v: rules.version }))}</button>
          <button type="button" class="btn btn-ghost" id="cal-discard">${t('cal.discard')}</button>
        </div>
      </div>`;
    document.getElementById('cal-approve').addEventListener('click', () => {
      const approved = { ...rules, status: 'approved', created: new Date().toISOString().slice(0, 10) };
      proposal = null;
      onApprove(approved);
      approvedVersion = approved.version;
      approvedMsg = `<p class="all-known">${esc(t('cal.approved', { v: approved.version }))}</p>`;
      el.result.innerHTML = approvedMsg;
    });
    document.getElementById('cal-discard').addEventListener('click', () => { proposal = null; renderProposal(); });
  }

  el.btn.addEventListener('click', () => {
    approvedMsg = '';
    approvedVersion = null;
    const base = getActive();
    const { train } = splitForCalibration(getEntries());
    if (train.length && !hasNewTrainingData(base, train)) {
      proposal = { error: t('cal.noNewData', { v: base.version, n: train.length }) };
      renderProposal();
      return;
    }
    try {
      const result = suggestRules(base, train);
      const next = Math.max(...getVersions().map((r) => versionNumber(r.version))) + 1;
      result.rules.version = `v${next}`;
      proposal = { ...result, base };
    } catch (err) {
      proposal = { error: err.message };
    }
    renderProposal();
  });

  el.versions.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-delete]');
    if (btn && window.confirm(t('cal.confirmDelete', { v: btn.dataset.delete }))) {
      onDelete(btn.dataset.delete);
    }
  });

  // Completed requests that cannot teach the rules yet, because their final scope is not confirmed.
  function renderPending() {
    const n = getEntries().filter((e) => e.split !== 'holdout' && e.actual_hours > 0 && !usableForCalibration(e)).length;
    el.pending.hidden = !n;
    el.pending.textContent = n ? t('cal.pending', { n }) : '';
  }

  function refresh() {
    renderTrend();
    renderVersions();
    renderGap();
    renderPending();
  }
  refresh();
  return {
    refresh,
    rerender() {
      if (approvedVersion) approvedMsg = `<p class="all-known">${esc(t('cal.approved', { v: approvedVersion }))}</p>`;
      refresh();
      renderProposal();
    },
  };
}
