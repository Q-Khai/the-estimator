// Build the simulated sample attachments in data/files/ with no dependencies:
// a covering email (.eml), scope notes (.docx), a field inventory (.xlsx) and a booklet outline (.pdf).
// The request is fictional. Its facts are spread across the files on purpose, so a reader
// has to use all four. Run: npm run make:files

import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateRawSync, crc32 } from 'node:zlib';

const OUT = new URL('../data/files/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const NOTE = 'SIMULATED: fictional request made for a hiring exercise. No real client, fund or person.';

// ---- Minimal ZIP writer (deflate), enough for .docx and .xlsx -------------------------
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (12 << 5) | 20;
  for (const [name, content] of entries) {
    const data = Buffer.from(content, 'utf8');
    const packed = deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- Covering email ----------------------------------------------------------------------
const eml = `From: Priya Osei <ops@halden-capital.example>
To: Intake <intake@digitization.example>
Subject: Halden Growth Fund V - subscription docs online
Date: Mon, 14 Dec 2026 09:12:00 +0000
Content-Type: text/plain; charset=utf-8

${NOTE}

Hi team,

We are opening Halden Growth Fund V to new investors in Q1 and want the
subscription booklet online instead of PDF and wet ink.

Attached:
- our scope notes (what we need, who signs, tax forms)
- the field inventory our counsel prepared, section by section
- the outline of the current booklet

The fund administrator needs the completed data exported to them.
We would like one round of review on our side, plus a final check by counsel.

Could you tell us how long this would take?

Thanks,
Priya
Operations, Halden Capital (fictional)
`;
writeFileSync(new URL('halden-cover-email.eml', OUT), eml);

// ---- Scope notes (.docx) -------------------------------------------------------------
const paragraphs = [
  ['Halden Growth Fund V: scope notes for online subscription', true],
  [NOTE, false],
  ['Investors', true],
  ['We accept three investor types: individuals, entities (LLCs, partnerships, corporations) and IRAs through a custodian.', false],
  ['Signers', true],
  ['Each subscription is signed by the investor, by a joint investor where there is one, and countersigned by the general partner.', false],
  ['Tax and KYC forms', true],
  ['Investors complete a W-9, a W-8BEN or a W-8BEN-E depending on their status. AML/KYC questions are already inside the booklet and are counted in the field inventory.', false],
  ['Side letters', true],
  ['Two anchor investors have side letters that change the booklet: one adds an ERISA representation section, the other a different capital call notice address. Both need their own version.', false],
  ['Language', true],
  ['English only for this fund.', false],
  ['Logic', true],
  ['The booklet shows different sections by investor type, and some questions only appear after earlier answers (for example, the custodian section only for IRAs). We would call this moderate branching.', false],
  ['Review', true],
  ['One review round by our operations team, then a final check by counsel: two rounds in total.', false],
];
const body = paragraphs
  .map(([text, heading]) => `<w:p>${heading ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : ''}<w:r>${heading ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`)
  .join('');
const docx = zip([
  ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
  ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
  ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`],
]);
writeFileSync(new URL('halden-scope-notes.docx', OUT), docx);

// ---- Field inventory (.xlsx) -----------------------------------------------------------
const inventory = [
  ['Section', 'Pages', 'Fillable fields', 'Notes'],
  ['Investor information', 4, 38, 'All investor types'],
  ['Investor type questionnaire', 3, 26, 'Branches by type'],
  ['Accredited investor and qualified purchaser', 5, 44, ''],
  ['AML / KYC', 4, 41, ''],
  ['Entity details and beneficial owners', 6, 63, 'Entities only'],
  ['IRA custodian section', 2, 18, 'IRAs only'],
  ['Wire and distribution instructions', 2, 22, ''],
  ['Representations and warranties', 8, 31, ''],
  ['ERISA', 2, 14, ''],
  ['Signature pages', 4, 33, 'Investor, joint investor, GP countersignature'],
  ['Total', 40, 330, ''],
];
const questions = [
  ['Open question', 'Owner'],
  ['Do side letter versions share the same signature pages?', 'Counsel'],
  ['Which export format does the administrator accept?', 'Operations'],
];
const col = (i) => String.fromCharCode(65 + i);
const sheetXml = (rows) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows
  .map((r, ri) => `<row r="${ri + 1}">${r
    .map((v, ci) => (typeof v === 'number'
      ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>`
      : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${xml(v)}</t></is></c>`))
    .join('')}</row>`)
  .join('')}</sheetData></worksheet>`;
const xlsx = zip([
  ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
  ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Field inventory" sheetId="1" r:id="rId1"/><sheet name="Open questions" sheetId="2" r:id="rId2"/><sheet name="About" sheetId="3" r:id="rId3"/></sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/></Relationships>`],
  ['xl/worksheets/sheet1.xml', sheetXml(inventory)],
  ['xl/worksheets/sheet2.xml', sheetXml(questions)],
  ['xl/worksheets/sheet3.xml', sheetXml([[NOTE]])],
]);
writeFileSync(new URL('halden-field-inventory.xlsx', OUT), xlsx);

// ---- Booklet outline (.pdf) -------------------------------------------------------------
const lines = [
  ['Halden Growth Fund V - Subscription Booklet', 16],
  ['Outline of the current PDF booklet', 11],
  [NOTE, 9],
  ['', 11],
  ['Total length: 40 pages, plus 2 pages of instructions that do not need form steps.', 11],
  ['Source: final, digital PDF with selectable text (not scanned).', 11],
  ['', 11],
  ['Part A  Instructions (pages 1-2)', 11],
  ['Part B  Investor information and investor type (pages 3-9)', 11],
  ['Part C  Accredited investor and qualified purchaser status (pages 10-14)', 11],
  ['Part D  AML / KYC (pages 15-18)', 11],
  ['Part E  Entity details and beneficial owners (pages 19-24)', 11],
  ['Part F  IRA custodian (pages 25-26)', 11],
  ['Part G  Wire instructions (pages 27-28)', 11],
  ['Part H  Representations, warranties and ERISA (pages 29-38)', 11],
  ['Part I  Signature pages (pages 39-42)', 11],
];
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
let y = 780;
const stream = lines.map(([text, size]) => {
  const op = `BT /F1 ${size} Tf 56 ${y} Td (${esc(text)}) Tj ET`;
  y -= size + 9;
  return op;
}).join('\n');
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
];
let pdf = '%PDF-1.4\n';
const offsets = [];
objects.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
const xref = Buffer.byteLength(pdf);
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(new URL('halden-booklet-outline.pdf', OUT), pdf, 'latin1');

console.log('Wrote 4 simulated sample files to data/files/');
