// "Add files" control on the client request panel: pick or drop files, read their text
// in the browser, and add it to the request box under a header per file.

import { ACCEPT, extractText, combine, nameFromFile } from './file-reader.js';
import { t } from './i18n.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STATUS_KEY = {
  reading: 'req.fileReading',
  ok: 'req.fileOk',
  truncated: 'req.fileTruncated',
  empty: 'req.fileEmpty',
  unsupported: 'req.fileUnsupported',
  tooBig: 'req.fileTooBig',
  failed: 'req.fileFailed',
};

export function initFiles() {
  const input = document.getElementById('request-files');
  const list = document.getElementById('request-file-list');
  const zone = document.getElementById('request-drop');
  const textEl = document.getElementById('request-text');
  const nameEl = document.getElementById('request-name');
  input.accept = ACCEPT;
  let items = []; // { name, status, detail }

  function render() {
    zone.dataset.dropLabel = t('req.drop');
    list.innerHTML = items
      .map((it) => {
        const bad = ['empty', 'unsupported', 'tooBig', 'failed'].includes(it.status);
        const cls = it.status === 'reading' ? 'is-reading' : bad ? 'is-error' : it.status === 'truncated' ? 'is-warn' : 'is-ok';
        return `<li class="${cls}"><span class="file-name">${esc(it.name)}</span><span class="file-state">${esc(t(STATUS_KEY[it.status], { n: Number(it.detail || 0).toLocaleString(), err: it.detail || '' }))}</span></li>`;
      })
      .join('');
    list.hidden = !items.length;
  }

  async function addFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    items = files.map((f) => ({ name: f.name, status: 'reading' }));
    render();
    zone.setAttribute('aria-busy', 'true');
    const results = [];
    for (const [i, f] of files.entries()) {
      const r = await extractText(f);
      results.push(r);
      items[i] = { name: r.name, status: r.status, detail: r.detail };
      render();
    }
    zone.removeAttribute('aria-busy');
    const good = results.filter((r) => r.text);
    if (!good.length) return;
    textEl.value = combine(textEl.value, good);
    if (!nameEl.value.trim()) nameEl.value = nameFromFile(good[0].name);
    // Let the AI reader and the save status react as if the user had typed.
    textEl.dispatchEvent(new Event('input', { bubbles: true }));
    textEl.scrollTop = textEl.scrollHeight;
  }

  input.addEventListener('change', async () => {
    await addFiles(input.files);
    input.value = '';
  });

  // Drag and drop onto the request panel.
  let depth = 0;
  zone.addEventListener('dragenter', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    depth++;
    zone.classList.add('is-dragging');
  });
  zone.addEventListener('dragover', (e) => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault();
  });
  zone.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) zone.classList.remove('is-dragging');
  });
  zone.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    depth = 0;
    zone.classList.remove('is-dragging');
    addFiles(e.dataTransfer.files);
  });

  render();
  document.getElementById('sample-select').addEventListener('change', () => { items = []; render(); });

  return { rerender: render, clear() { items = []; render(); } };
}
