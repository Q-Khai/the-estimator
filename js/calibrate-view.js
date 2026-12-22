// "Improve the rules" panel: measure each rules version on held-out records,
// suggest new weights from the log, and let a person approve or discard them.

import { suggestRules, evaluate, splitForCalibration } from './calibrate.js';
import { variance } from './log.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => (x == null || Number.isNaN(x) ? '–' : `${(x * 100).toFixed(1)}%`);
const signed = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const versionNumber = (v) => Number(String(v).replace(/\D/g, '')) || 0;

export function initCalibration({ getEntries, getVersions, getActive, onApprove, onDelete }) {
  const el = {
    versions: document.getElementById('cal-versions'),
    gap: document.getElementById('cal-gap'),
    btn: document.getElementById('cal-suggest'),
    result: document.getElementById('cal-result'),
  };
  let proposal = null;

  function renderVersions() {
    const { holdout } = splitForCalibration(getEntries());
    const active = getActive().version;
    if (!holdout.length) {
      el.versions.innerHTML = '<p class="muted">No held-out records with actual hours in the log, so versions cannot be compared. Reset the log to the sample data to see the comparison.</p>';
      return;
    }
    const rows = getVersions().map((r) => {
      const intake = evaluate(r, holdout, 'intake');
      const conf = evaluate(r, holdout, 'confirmed');
      return `<tr class="${r.version === active ? 'is-active' : ''}">
        <th scope="row">${esc(r.version)}${r.version === active ? ' <span class="tag tag-ok">active</span>' : ''}
          <span class="detail">${esc(r.source === 'browser' ? 'Approved in this browser' : r.status === 'baseline' ? 'Baseline' : 'Calibrated, shipped with the app')}${r.based_on ? `, from ${esc(r.based_on)}` : ''}</span></th>
        <td class="num">${pct(intake.meanAbsPct)}</td>
        <td class="num">${pct(conf.meanAbsPct)}</td>
        <td class="num">${intake.count ? `${Math.round(intake.within20 * 100)}%` : '–'}</td>
        <td>${r.source === 'browser' ? `<button type="button" class="btn btn-ghost btn-small" data-delete="${esc(r.version)}">Delete</button>` : ''}</td>
      </tr>`;
    }).join('');
    el.versions.innerHTML = `
      <table class="cal-table">
        <caption>Accuracy on ${holdout.length} held-out records (never used for fitting) · simulated data</caption>
        <thead><tr><th scope="col">Rules</th><th scope="col" class="num">Mean abs. error at intake</th><th scope="col" class="num">…with confirmed scope</th><th scope="col" class="num">Within ±20% at intake</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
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
      stats.push(`<div class="stat"><div class="stat-value">${pct(intake.meanAbsPct)} → ${pct(conf.meanAbsPct)}</div><div class="stat-label">rules ${esc(active.version)} on held-out records: error with what the email said, then with the full scope confirmed</div></div>`);
    }
    if (complete.length && partial.length) {
      stats.push(`<div class="stat"><div class="stat-value">${pct(mae(complete))} vs ${pct(mae(partial))}</div><div class="stat-label">logged estimates: requests with every factor (${complete.length}) vs with something missing (${partial.length})</div></div>`);
    }
    if (!stats.length) { el.gap.innerHTML = ''; return; }
    el.gap.innerHTML = `
      <h3 class="cal-subhead">Cost of missing information</h3>
      <div class="gap-grid">${stats.join('')}</div>
      <p class="log-note">Better weights cannot fix error that comes from information the client did not give. The questions listed with each estimate are there to close that gap before committing to a number. Simulated data.</p>`;
  }

  function renderProposal() {
    if (!proposal) { el.result.innerHTML = ''; return; }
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
      ? changes.map((c) => `<tr><th scope="row">${esc(c.label)}</th><td class="num">${c.from}</td><td class="num">${c.to}</td><td class="num">${c.pct == null ? 'new' : signed(c.pct)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="muted">No weight needs to change: the data agrees with the current rules.</td></tr>';
    el.result.innerHTML = `
      <div class="proposal">
        <h3>Suggested ${esc(rules.version)}, based on ${esc(base.version)}</h3>
        <p class="muted">Fitted on ${trainedOn.length} completed entries with confirmed scope (${esc(trainedOn.slice(0, 3).join(', '))}${trainedOn.length > 3 ? ', …' : ''}). Held-out records were not used.</p>
        <div class="table-scroll">
          <table class="cal-table">
            <caption>Weight changes</caption>
            <thead><tr><th scope="col">Rule</th><th scope="col" class="num">${esc(base.version)}</th><th scope="col" class="num">Suggested</th><th scope="col" class="num">Change</th></tr></thead>
            <tbody>${changeRows}</tbody>
          </table>
        </div>
        ${holdout.length ? `
        <table class="cal-table">
          <caption>Check on ${holdout.length} held-out records · simulated data</caption>
          <thead><tr><th scope="col">Mean abs. error</th><th scope="col" class="num">${esc(base.version)}</th><th scope="col" class="num">Suggested</th></tr></thead>
          <tbody>
            <tr><th scope="row">At intake</th><td class="num">${pct(before.meanAbsPct)}</td><td class="num">${pct(after.meanAbsPct)}</td></tr>
            <tr><th scope="row">With confirmed scope</th><td class="num">${pct(beforeC.meanAbsPct)}</td><td class="num">${pct(afterC.meanAbsPct)}</td></tr>
          </tbody>
        </table>` : ''}
        <p class="${better ? 'all-known' : 'notice'}">${better
          ? 'The suggestion is more accurate on records it never saw. Approve it to use it for new estimates.'
          : holdout.length ? 'The suggestion is not more accurate on the held-out records. Keep the current rules unless you have a reason to change.' : 'There are no held-out records to check the suggestion against.'}</p>
        <div class="proposal-actions">
          <button type="button" class="btn btn-primary" id="cal-approve">Approve as ${esc(rules.version)} and use it</button>
          <button type="button" class="btn btn-ghost" id="cal-discard">Discard</button>
        </div>
      </div>`;
    document.getElementById('cal-approve').addEventListener('click', () => {
      const approved = { ...rules, status: 'approved', created: new Date().toISOString().slice(0, 10) };
      proposal = null;
      onApprove(approved);
      el.result.innerHTML = `<p class="all-known">Approved ${esc(approved.version)}. New estimates now use it; past estimates keep the version they were made with.</p>`;
    });
    document.getElementById('cal-discard').addEventListener('click', () => { proposal = null; renderProposal(); });
  }

  el.btn.addEventListener('click', () => {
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
    if (btn && window.confirm(`Delete rules ${btn.dataset.delete} from this browser? Estimates already made with it keep their numbers.`)) {
      onDelete(btn.dataset.delete);
    }
  });

  function refresh() {
    renderVersions();
    renderGap();
  }
  refresh();
  return { refresh };
}
