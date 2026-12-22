// UI for the AI reading step: load a sample request, read it with Claude (visitor's own key)
// or show the reading pre-generated during development, review it, then apply it to the form.
import { checkReading, readWithClaude, MODEL } from './ai-reader.js';

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function showValue(factor, value) {
  if (value === null) return '<span class="muted">Not stated</span>';
  if (factor.kind === 'flat_if_true') return value ? 'Yes' : 'No';
  if (factor.kind === 'multiplier_choice') return escapeHtml(factor.options.find((o) => o.value === value)?.label ?? value);
  return escapeHtml(value);
}

export async function initAiReader({ getRules, applyInputs }) {
  const $ = (id) => document.getElementById(id);
  const textEl = $('request-text');
  const nameEl = $('request-name');
  const out = $('ai-result');
  const status = $('ai-status');
  let samples = [];
  let pregenerated = { readings: {} };
  let current = null; // { checked, source }

  try {
    const [s, r] = await Promise.all([
      fetch('data/samples.json').then((x) => x.json()),
      fetch('data/readings.json').then((x) => x.json()),
    ]);
    samples = s.records;
    pregenerated = r;
  } catch {
    status.textContent = 'Sample requests could not be loaded. You can still paste a request.';
  }

  const select = $('sample-select');
  select.innerHTML =
    '<option value="">Choose a simulated request...</option>' +
    samples.map((r) => `<option value="${r.id}">${r.id} ${escapeHtml(r.codename)}</option>`).join('');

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
        const flag = item.value === null ? '' : item.verified ? '<span class="ok" title="Quote found in the request">&#10003;</span>' : '<span class="warn" title="Quote not found in the request">check</span>';
        return `<tr class="${item.value === null ? 'missing' : ''}">
          <th scope="row">${escapeHtml(f.label)}</th>
          <td>${showValue(f, item.value)}</td>
          <td class="evidence">${item.evidence ? `&ldquo;${escapeHtml(item.evidence)}&rdquo; ${flag}` : ''}</td></tr>`;
      })
      .join('');
    const problems = checked.problems.length
      ? `<ul class="ai-problems">${checked.problems.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
      : '';
    const questions = checked.questions.length
      ? `<details class="ai-questions"><summary>Questions the reader drafted (${checked.questions.length})</summary><ol>${checked.questions
          .map((q) => `<li>${escapeHtml(q.question)}</li>`)
          .join('')}</ol></details>`
      : '';
    out.innerHTML = `
      <p class="ai-source">${escapeHtml(source)}</p>
      <p class="ai-summary">${escapeHtml(checked.summary)}</p>
      <p class="muted">${rules.factors.length - checked.missing.length} of ${rules.factors.length} factors stated; ${checked.missing.length} not stated. Review each value against its quote before applying.</p>
      ${problems}
      <div class="table-scroll"><table class="ai-table">
        <thead><tr><th scope="col">Factor</th><th scope="col">Reading</th><th scope="col">Evidence from the request</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${questions}
      <div class="ai-actions">
        <button type="button" class="btn btn-primary btn-small" id="ai-apply">Apply to form</button>
        <span class="muted">You can still edit any factor afterwards. Factors not stated are left as Unknown.</span>
      </div>`;
  }

  function show(reading, source) {
    const checked = checkReading(reading, getRules(), textEl.value);
    if (!checked.ok) {
      status.textContent = checked.problems.join(' ');
      current = null;
    } else {
      current = { checked, source };
      status.textContent = '';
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
    status.textContent = 'Sample loaded. Read it with Claude, or show the pre-generated reading.';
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
      'Pre-generated by Claude during development, using the same instructions as the live reader. Not a live API call.'
    );
  });

  $('ai-read').addEventListener('click', async () => {
    const btn = $('ai-read');
    btn.disabled = true;
    status.textContent = 'Reading with Claude... this can take up to a minute.';
    try {
      const { reading, model } = await readWithClaude({ apiKey: $('ai-key').value.trim(), requestText: textEl.value, rules: getRules() });
      show(reading, `Live reading by ${model || MODEL}, using your API key.`);
    } catch (err) {
      status.textContent = err.message;
    } finally {
      syncButtons();
    }
  });

  out.addEventListener('click', (e) => {
    if (e.target.id !== 'ai-apply' || !current) return;
    applyInputs(current.checked.inputs);
    status.textContent = 'Applied. Check the factors below, then the estimate.';
  });

  syncButtons();
  return {
    // rules version changed: re-check the reading against the new rules
    refresh() {
      if (current) show({ summary: current.checked.summary, factors: current.checked.factors, questions: current.checked.questions }, current.source);
    },
  };
}
