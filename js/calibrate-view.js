// "Improve the rules" panel: measure each rules version on held-out records,
// suggest new weights from the log, and let a person approve or discard them.

import { suggestRules, evaluate, splitForCalibration, accuracyTrend } from './calibrate.js';
import { variance } from './log.js';
import { t, factorLabel, baseLabel, getLang } from './i18n.js';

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
      <table class="cal-table">
        <caption>${t('cal.caption', { n: holdout.length })}</caption>
        <thead><tr><th scope="col">${t('cal.colRules')}</th><th scope="col" class="num">${t('cal.colIntake')}</th><th scope="col" class="num">${t('cal.colConfirmed')}</th><th scope="col" class="num">${t('cal.colWithin')}</th><th scope="col"><span class="sr-only">${t('log.colActions')}</span></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  // Line chart: mean absolute error per month, one line per rules version.
  function renderTrend() {
    const versions = getVersions();
    const active = getActive().version;
    const { months, series, holdoutFrom } = accuracyTrend(versions, getEntries());
    if (months.length < 2) { el.trend.innerHTML = ''; return; }
    const W = 720, H = 240, L = 44, R = 16, T = 22, B = 30;
    const all = series.flatMap((s) => s.points.map((p) => p.mae)).filter((v) => v != null);
    const top = Math.max(0.1, Math.ceil(Math.max(...all) * 10) / 10);
    const step = top > 0.6 ? 0.2 : 0.1;
    const xStep = (W - L - R) / (months.length - 1);
    const x = (i) => L + i * xStep;
    const y = (v) => T + (1 - v / top) * (H - T - B);
    const locale = getLang() === 'vi' ? 'vi-VN' : 'en-GB';
    const monthName = (m) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' });
    const grid = [];
    for (let v = 0; v <= top + 1e-9; v += step) {
      grid.push(`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="trend-grid"/><text x="${L - 8}" y="${y(v) + 4}" class="trend-axis" text-anchor="end">${Math.round(v * 100)}%</text>`);
    }
    const hi = holdoutFrom ? months.indexOf(holdoutFrom) : -1;
    const band = hi >= 0
      ? `<rect x="${hi === 0 ? L : x(hi) - xStep / 2}" y="${T - 14}" width="${W - R - (hi === 0 ? L : x(hi) - xStep / 2)}" height="${H - B - T + 14}" class="trend-band"/>
         <text x="${(hi === 0 ? L : x(hi) - xStep / 2) + 8}" y="${T - 3}" class="trend-band-label">${esc(t('cal.trendHoldout'))}</text>`
      : '';
    const ordered = [...series].sort((a, b) => (a.version === active) - (b.version === active));
    const lines = ordered.map((s) => {
      const cls = s.version === active ? 'trend-line is-active' : 'trend-line';
      const pts = s.points.map((p, i) => (p.mae == null ? null : [x(i), y(p.mae), p])).filter(Boolean);
      const path = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
      const dots = pts.map(([px, py, p]) => `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.5"><title>${esc(t('cal.trendPoint', { month: monthName(p.month), v: s.version, pct: pct(p.mae), n: p.count }))}</title></circle>`).join('');
      return `<g class="${cls}"><path d="${path}"/>${dots}</g>`;
    }).join('');
    const labels = months.map((m, i) => `<text x="${x(i)}" y="${H - 8}" class="trend-axis" text-anchor="middle">${esc(monthName(m))}</text>`).join('');
    const { holdout } = splitForCalibration(getEntries());
    const summary = versions.map((r) => `${r.version} ${pct(evaluate(r, holdout, 'intake').meanAbsPct)}`).join(', ');
    const legend = ordered.slice().reverse().map((s) => `<span class="trend-key${s.version === active ? ' is-active' : ''}"><i></i>${esc(s.version)}${s.version === active ? ` · ${t('cal.active')}` : ''}</span>`).join('');
    el.trend.innerHTML = `
      <figure class="trend">
        <div class="trend-head">
          <h3 class="cal-subhead">${t('cal.trendTitle')}</h3>
          <div class="trend-legend">${legend}</div>
        </div>
        <div class="trend-scroll"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('cal.trendAria', { list: summary }))}">
          ${band}${grid.join('')}${labels}${lines}
        </svg></div>
        <figcaption class="log-note">${t('cal.trendNote')}</figcaption>
      </figure>`;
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
      <h3 class="cal-subhead">${t('cal.gapTitle')}</h3>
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
        <table class="cal-table">
          <caption>${t('cal.check', { n: holdout.length })}</caption>
          <thead><tr><th scope="col">${t('cal.colMae')}</th><th scope="col" class="num">${esc(base.version)}</th><th scope="col" class="num">${t('cal.colSuggested')}</th></tr></thead>
          <tbody>
            <tr><th scope="row">${t('cal.atIntake')}</th><td class="num">${pct(before.meanAbsPct)}</td><td class="num">${pct(after.meanAbsPct)}</td></tr>
            <tr><th scope="row">${t('cal.withConfirmed')}</th><td class="num">${pct(beforeC.meanAbsPct)}</td><td class="num">${pct(afterC.meanAbsPct)}</td></tr>
          </tbody>
        </table>` : ''}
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

  function refresh() {
    renderTrend();
    renderVersions();
    renderGap();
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
