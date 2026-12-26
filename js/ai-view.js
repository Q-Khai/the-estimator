// UI for the AI reading step: load a sample request, read it with Claude (visitor's own key)
// or show the reading pre-generated during development, review it, then apply it to the form.
import { checkReading, readWithClaude, MODEL } from './ai-reader.js';
import { t, factorLabel, optionLabel } from './i18n.js';

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function showValue(factor, value) {
  if (value === null) return `<span class="muted">${t('ai.notStated')}</span>`;
  if (factor.kind === 'flat_if_true') return t(value ? 'yes' : 'no');
  if (factor.kind === 'multiplier_choice') {
    const o = factor.options.find((x) => x.value === value);
    return escapeHtml(o ? optionLabel(factor, o) : value);
  }
  return escapeHtml(value);
}

export async function initAiReader({ getRules, applyInputs }) {
  const $ = (id) => document.getElementById(id);
  const textEl = $('request-text');
  const nameEl = $('request-name');
  const out = $('ai-result');
  const status = $('ai-status');
  let samples = [];
  let messy = [];
  let pregenerated = { readings: {} };
  let current = null; // { checked, source: { key, vars } }
  let statusMsg = null; // { key, vars } or { text } for errors from the API
  const setStatus = (msg) => {
    statusMsg = msg;
    status.textContent = !msg ? '' : msg.text ?? t(msg.key, msg.vars);
  };

  try {
    const [s, r, m] = await Promise.all([
      fetch('data/samples.json').then((x) => x.json()),
      fetch('data/readings.json').then((x) => x.json()),
      fetch('data/messy.json').then((x) => x.json()),
    ]);
    messy = m.records;
    samples = [...s.records, ...messy];
    pregenerated = r;
  } catch {
    setStatus({ key: 'ai.loadFailed' });
  }

  const select = $('sample-select');
  const fillSelect = () => {
    const chosen = select.value;
    select.innerHTML =
    `<option value="">${escapeHtml(t('req.samplePh'))}</option>` +
    `<optgroup label="${escapeHtml(t('req.groupSamples'))}">` +
    samples.filter((r) => !r.challenge).map((r) => `<option value="${r.id}">${r.id} ${escapeHtml(r.codename)}</option>`).join('') +
    `</optgroup><optgroup label="${escapeHtml(t('req.groupMessy'))}">` +
    messy.map((r) => `<option value="${r.id}">${r.id} ${escapeHtml(r.codename)}: ${escapeHtml(r.challenge.split(':')[0])}</option>`).join('') +
    '</optgroup>';
    select.value = chosen;
  };
  fillSelect();

  const matchingSample = () => samples.find((r) => r.request_text.trim() === textEl.value.trim());

  function syncButtons() {
    const sample = matchingSample();
    $('ai-pregen').disabled = !(sample && pregenerated.readings[sample.id]);
    $('ai-read').disabled = !textEl.value.trim();
  }

  function render() {
    if (!current) {
      out.innerHTML = '';
      return;
    }
    const { checked, source } = current;
    const rules = getRules();
    const rows = rules.factors
      .map((f) => {
        const item = checked.factors[f.id];
        const flag = item.value === null ? '' : item.verified ? `<span class="ok" title="${escapeHtml(t('ai.quoteFound'))}">&#10003;</span>` : `<span class="warn" title="${escapeHtml(t('ai.quoteMissing'))}">${t('ai.check')}</span>`;
        return `<tr class="${item.value === null ? 'missing' : ''}">
          <th scope="row">${escapeHtml(factorLabel(f))}</th>
          <td>${showValue(f, item.value)}</td>
          <td class="evidence">${item.evidence ? `&ldquo;${escapeHtml(item.evidence)}&rdquo; ${flag}` : ''}</td></tr>`;
      })
      .join('');
    const issueText = (i) => {
      const f = rules.factors.find((x) => x.id === i.id);
      return t(i.code === 'invalid' ? 'ai.issueInvalid' : 'ai.issueUnverified', { label: f ? factorLabel(f) : i.id, value: i.value });
    };
    const problems = checked.issues.length
      ? `<ul class="ai-problems">${checked.issues.map((i) => `<li>${escapeHtml(issueText(i))}</li>`).join('')}</ul>`
      : '';
    const questions = checked.questions.length
      ? `<details class="ai-questions"><summary>${t('ai.questions', { n: checked.questions.length })}</summary><ol>${checked.questions
          .map((q) => `<li>${escapeHtml(q.question)}</li>`)
          .join('')}</ol></details>`
      : '';
    out.innerHTML = `
      <p class="ai-source">${escapeHtml(t(source.key, source.vars))}</p>
      <p class="ai-summary">${escapeHtml(checked.summary)}</p>
      <p class="muted">${t('ai.counts', { stated: rules.factors.length - checked.missing.length, total: rules.factors.length, missing: checked.missing.length })}</p>
      ${t('ai.contentNote') ? `<p class="muted content-note">${t('ai.contentNote')}</p>` : ''}
      ${problems}
      <div class="table-scroll"><table class="ai-table">
        <thead><tr><th scope="col">${t('ai.colFactor')}</th><th scope="col">${t('ai.colReading')}</th><th scope="col">${t('ai.colEvidence')}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${questions}
      <div class="ai-actions">
        <button type="button" class="btn btn-primary btn-small" id="ai-apply">${t('ai.apply')}</button>
        <span class="muted">${t('ai.applyNote')}</span>
      </div>`;
  }

  function show(reading, source) {
    const checked = checkReading(reading, getRules(), textEl.value);
    if (!checked.ok) {
      setStatus({ text: checked.problems.join(' ') });
      current = null;
    } else {
      current = { checked, source };
      setStatus(null);
    }
    render();
  }

  select.addEventListener('change', () => {
    const rec = samples.find((r) => r.id === select.value);
    if (!rec) return;
    nameEl.value = `${rec.id} ${rec.codename}`;
    textEl.value = rec.request_text;
    textEl.dispatchEvent(new Event('input'));
    current = null;
    render();
    setStatus(rec.challenge ? { key: 'ai.messyLoaded', vars: { challenge: rec.challenge } } : { key: 'ai.sampleLoaded' });
  });

  textEl.addEventListener('input', () => {
    if (current) {
      current = null;
      render();
    }
    syncButtons();
  });

  $('ai-pregen').addEventListener('click', () => {
    const rec = matchingSample();
    if (!rec) return;
    show(
      pregenerated.readings[rec.id],
      { key: 'ai.srcPregen' }
    );
  });

  $('ai-read').addEventListener('click', async () => {
    const btn = $('ai-read');
    btn.disabled = true;
    setStatus({ key: 'ai.reading' });
    try {
      const { reading, model } = await readWithClaude({ apiKey: $('ai-key').value.trim(), requestText: textEl.value, rules: getRules() });
      show(reading, { key: 'ai.srcLive', vars: { model: model || MODEL } });
    } catch (err) {
      setStatus({ text: err.message });
    } finally {
      syncButtons();
    }
  });

  out.addEventListener('click', (e) => {
    if (e.target.id !== 'ai-apply' || !current) return;
    applyInputs(current.checked.inputs);
    setStatus({ key: 'ai.applied' });
  });

  syncButtons();
  return {
    // new request: forget the reading and the chosen sample
    clear() {
      current = null;
      select.value = '';
      render();
      setStatus(null);
      syncButtons();
    },
    // language changed: redraw labels and the current reading
    rerender() {
      fillSelect();
      setStatus(statusMsg);
      render();
    },
    // rules version changed: re-check the reading against the new rules
    refresh() {
      if (current) show({ summary: current.checked.summary, factors: current.checked.factors, questions: current.checked.questions }, current.source);
    },
  };
}
