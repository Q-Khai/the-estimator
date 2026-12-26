import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileKind, rowsToText, sheetsToText, tidy, combine, nameFromFile, extractText, MAX_TEXT_CHARS } from '../js/file-reader.js';

const fileFrom = (name, text) => new File([text], name);

test('file kind comes from the extension, case-insensitive', () => {
  assert.equal(fileKind('Scope.DOCX'), 'docx');
  assert.equal(fileKind('fields.xlsx'), 'sheet');
  assert.equal(fileKind('old.xls'), 'sheet');
  assert.equal(fileKind('list.csv'), 'csv');
  assert.equal(fileKind('booklet.pdf'), 'pdf');
  assert.equal(fileKind('mail.eml'), 'text');
  assert.equal(fileKind('notes.txt'), 'text');
  assert.equal(fileKind('scan.png'), null);
  assert.equal(fileKind('legacy.doc'), null);
});

test('rows become lines, empty rows and trailing empty cells are dropped', () => {
  assert.equal(rowsToText([['Section', 'Fields', ''], ['', '', ''], ['KYC', 41, null]]), 'Section | Fields\nKYC | 41');
});

test('each sheet is labelled with its name, empty sheets are skipped', () => {
  const text = sheetsToText([
    { name: 'Fields', rows: [['A', 1]] },
    { name: 'Blank', rows: [['', '']] },
    { name: 'Questions', rows: [['Q1']] },
  ]);
  assert.equal(text, 'Sheet: Fields\nA | 1\n\nSheet: Questions\nQ1');
});

test('tidy unifies line breaks and squeezes blank lines', () => {
  assert.equal(tidy('a  \r\n\r\n\r\n\r\nb\rc '), 'a\n\nb\nc');
});

test('combine keeps the typed email first, then a header per file', () => {
  const out = combine('Hi team', [{ name: 'a.docx', text: 'Notes' }, { name: 'b.pdf', text: '' }, { name: 'c.xlsx', text: 'Rows' }]);
  assert.equal(out, 'Hi team\n\n=== File: a.docx ===\nNotes\n\n=== File: c.xlsx ===\nRows');
  assert.equal(combine('', [{ name: 'a.txt', text: 'x' }]), '=== File: a.txt ===\nx');
});

test('a request name is made from the file name', () => {
  assert.equal(nameFromFile('halden-scope_notes.v2.docx'), 'halden scope notes.v2');
});

test('plain text, email and CSV files are read without any library', async () => {
  const eml = readFileSync(new URL('../data/files/halden-cover-email.eml', import.meta.url), 'utf8');
  const r1 = await extractText(fileFrom('halden-cover-email.eml', eml));
  assert.equal(r1.status, 'ok');
  assert.match(r1.text, /fund administrator needs the completed data exported/);
  const r2 = await extractText(fileFrom('fields.csv', 'Section,Fields\n"AML, KYC",41\n'));
  assert.equal(r2.text, 'Section | Fields\nAML, KYC | 41');
});

test('unsupported, empty and very long files are reported, not guessed', async () => {
  assert.equal((await extractText(fileFrom('scan.png', 'x'))).status, 'unsupported');
  assert.equal((await extractText(fileFrom('blank.txt', '   \n  '))).status, 'empty');
  const long = await extractText(fileFrom('long.txt', 'word '.repeat(20000)));
  assert.equal(long.status, 'truncated');
  assert.equal(long.text.length, MAX_TEXT_CHARS);
});

test('every sample attachment is labelled as simulated', () => {
  for (const f of ['halden-cover-email.eml', 'halden-booklet-outline.pdf']) {
    assert.match(readFileSync(new URL(`../data/files/${f}`, import.meta.url), 'latin1'), /SIMULATED: fictional request/);
  }
});
