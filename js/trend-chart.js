// Accuracy-over-time line chart, shared by the Rules view and the Dashboard.

import { accuracyTrend, evaluate, splitForCalibration } from './calibrate.js';
import { t, getLang } from './i18n.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => (x == null || Number.isNaN(x) ? '–' : `${(x * 100).toFixed(1)}%`);

export function trendFigure({ versions, entries, active, title = true, note = true, help = '' }) {
  const { months, series, holdoutFrom } = accuracyTrend(versions, entries);
  if (months.length < 2) return '';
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
  const { holdout } = splitForCalibration(entries);
  const summary = versions.map((r) => `${r.version} ${pct(evaluate(r, holdout, 'intake').meanAbsPct)}`).join(', ');
  const legend = ordered.slice().reverse().map((s) => `<span class="trend-key${s.version === active ? ' is-active' : ''}"><i></i>${esc(s.version)}${s.version === active ? ` · ${t('cal.active')}` : ''}</span>`).join('');
  return `
    <figure class="trend">
      <div class="trend-head">
        ${title ? `<h3 class="cal-subhead">${t('cal.trendTitle')}${help}</h3>` : ''}
        <div class="trend-legend">${legend}</div>
      </div>
      <div class="trend-scroll"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('cal.trendAria', { list: summary }))}">
        ${band}${grid.join('')}${labels}${lines}
      </svg></div>
      ${note ? `<figcaption class="log-note">${t('cal.trendNote')}</figcaption>` : ''}
    </figure>`;
}
