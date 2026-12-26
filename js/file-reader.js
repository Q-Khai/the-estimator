// Turn the files a client sent (Word, Excel, CSV, PDF, plain text or email) into plain text,
// in the browser. Nothing is uploaded: the text goes into the request box like a pasted email.
// The parsing libraries are loaded from public CDNs only when a file of that type is added.

import { parseCsv } from './log.js';

export const ACCEPT = '.docx,.xlsx,.xls,.csv,.pdf,.txt,.eml,.md';
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_CHARS = 60000;

const LIB = {
  mammoth: 'https://esm.sh/mammoth@1.8.0',
  xlsx: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs',
  pdf: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs',
  pdfWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs',
};

/** Which reader a file needs, from its name. null = not supported. */
export function fileKind(name) {
  const ext = String(name).toLowerCase().split('.').pop();
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx' || ext === 'xls') return 'sheet';
  if (ext === 'csv') return 'csv';
  if (ext === 'pdf') return 'pdf';
  if (['txt', 'eml', 'md'].includes(ext)) return 'text';
  return null;
}

/** Rows of a sheet as text: one line per non-empty row, cells joined with " | ". */
export function rowsToText(rows) {
  return rows
    .map((r) => r.map((c) => String(c ?? '').trim()))
    .filter((r) => r.some(Boolean))
    .map((r) => {
      let end = r.length;
      while (end > 0 && !r[end - 1]) end--;
      return r.slice(0, end).join(' | ');
    })
    .join('\n');
}

/** Several sheets as text, each under its name. */
export function sheetsToText(sheets) {
  return sheets
    .map((s) => ({ name: s.name, body: rowsToText(s.rows) }))
    .filter((s) => s.body)
    .map((s) => `Sheet: ${s.name}\n${s.body}`)
    .join('\n\n');
}

/** Tidy extracted text: unify line breaks, drop trailing spaces and runs of blank lines. */
export function tidy(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Put the request together: what is already in the box (often the covering email),
 * then each file under a header with its name.
 */
export function combine(existing, parts) {
  const blocks = parts.filter((p) => p.text).map((p) => `=== File: ${p.name} ===\n${p.text}`);
  return [String(existing || '').trim(), ...blocks].filter(Boolean).join('\n\n');
}

/** A request name from the first file, when the user has not typed one. */
export function nameFromFile(fileName) {
  return String(fileName).replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

async function readDocx(buffer) {
  const mod = await import(LIB.mammoth);
  const mammoth = mod.default || mod;
  const { value } = await mammoth.extractRawText({ arrayBuffer: buffer });
  return value;
}

async function readSheet(buffer) {
  const XLSX = await import(LIB.xlsx);
  const book = XLSX.read(buffer, { type: 'array' });
  const sheets = book.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: false, defval: '' }),
  }));
  return sheetsToText(sheets);
}

let pdfLib = null;
async function readPdf(buffer) {
  if (!pdfLib) {
    pdfLib = await import(LIB.pdf);
    // Browsers refuse a worker script from another origin, so run it from a same-origin blob.
    try {
      const src = await fetch(LIB.pdfWorker).then((r) => r.text());
      pdfLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    } catch {
      pdfLib.GlobalWorkerOptions.workerSrc = LIB.pdfWorker;
    }
  }
  const doc = await pdfLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.map((it) => it.str + (it.hasEOL ? '\n' : ' ')).join(''));
  }
  return { text: pages.join('\n\n'), pages: doc.numPages };
}

/**
 * Read one File. Returns { name, text, status, detail }.
 * status: 'ok' | 'truncated' | 'empty' | 'unsupported' | 'tooBig' | 'failed'.
 */
export async function extractText(file) {
  const name = file.name;
  const kind = fileKind(name);
  if (!kind) return { name, text: '', status: 'unsupported' };
  if (file.size > MAX_FILE_BYTES) return { name, text: '', status: 'tooBig' };
  try {
    let raw;
    if (kind === 'text') raw = await file.text();
    else if (kind === 'csv') raw = rowsToText(parseCsv(await file.text()));
    else {
      const buffer = await file.arrayBuffer();
      if (kind === 'docx') raw = await readDocx(buffer);
      else if (kind === 'sheet') raw = await readSheet(buffer);
      else raw = (await readPdf(buffer)).text;
    }
    let text = tidy(raw);
    // A scanned PDF has pages but almost no text layer.
    if (text.replace(/\s/g, '').length < 20) return { name, text: '', status: 'empty' };
    if (text.length > MAX_TEXT_CHARS) {
      text = text.slice(0, MAX_TEXT_CHARS);
      return { name, text, status: 'truncated', detail: MAX_TEXT_CHARS };
    }
    return { name, text, status: 'ok', detail: text.length };
  } catch (err) {
    return { name, text: '', status: 'failed', detail: err?.message || String(err) };
  }
}
