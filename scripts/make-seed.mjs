// Turns the Excel into SQL for the first import: node make-seed.mjs <xlsx> <out.sql>
import ExcelJS from 'exceljs';
import { writeFileSync } from 'node:fs';
import { normalizePhone } from '../src/phone.js';

const [, , input, output] = process.argv;
const book = new ExcelJS.Workbook();
await book.xlsx.readFile(input);
const value = (cell) => {
  let v = cell.value;
  if (v && typeof v === 'object') v = v.richText ? v.richText.map((t) => t.text).join('') : v.result ?? null;
  return typeof v === 'string' ? v.trim() || null : v ?? null;
};
const sql = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const insert = (table, row) => out.push(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(sql).join(', ')});`);
const out = [];

// Tier T is the app's own (see migrations/0004): it goes just before G unless the Excel has one.
const tierRows = [];
book.getWorksheet('Tier').eachRow((r) => tierRows.push([value(r.getCell(1)), value(r.getCell(2))]));
if (!tierRows.some(([c]) => c === 'T') && tierRows.some(([c]) => c === 'G')) tierRows.splice(tierRows.findIndex(([c]) => c === 'G'), 0, ['T', 'Here for now (usually Gulf)']);
tierRows.forEach(([code, meaning], i) => insert('tiers', { code, meaning, sort_order: i + 1 }));

let people = 0;
book.getWorksheet('Cadres').eachRow((r, i) => {
  if (i === 1 || value(r.getCell(1)) === null) return;
  const c = (n) => value(r.getCell(n));
  insert('people', {
    id: c(1), name: c(2), phone: normalizePhone(c(3)), unit: c(4), type: c(5), blood_group: c(6),
    to_be_member: c(7), tier: c(8), status: c(9), location: c(10), notes: c(11),
  });
  people++;
});

// Each recorded Excel status becomes one log entry, so the app can build on it.
const KIND = { Contacted: 'message', Confirmed: 'coming', 'Not coming': 'not_coming', Attended: 'attended' };
const STATUS = { message: 'waiting', coming: 'coming', not_coming: 'not_coming', attended: 'attended' };

// Program columns come in pairs (Assigned To, Status) from column I. Unused "Program N" slots are skipped.
const sheet = book.getWorksheet('Programs');
let programs = 0, entries = 0;
for (let col = 9; col <= 19; col += 2) {
  const rows = [];
  for (let i = 8; i <= sheet.rowCount; i++) {
    const [person, assigned, status] = [1, col, col + 1].map((n) => value(sheet.getCell(i, n)));
    if (assigned) throw new Error(`Row ${i} has a caller name (${assigned}); this import expects none.`);
    if (person === null || !status || status === 'Not contacted') continue;
    if (!KIND[status]) throw new Error(`Row ${i} has a status this import does not know: ${status}`);
    rows.push({ person, kind: KIND[status] });
  }
  if (!rows.length) continue;
  const rawDate = value(sheet.getCell(5, col));
  const d = rawDate ? new Date(`${rawDate} UTC`) : null;
  const id = ++programs;
  insert('programs', { id, name: value(sheet.getCell(4, col)), date: d && !isNaN(d) ? d.toISOString().slice(0, 10) : null });
  for (const r of rows) {
    insert('entries', { program_id: id, person_id: r.person, status: STATUS[r.kind] });
    insert('events', { program_id: id, person_id: r.person, kind: r.kind, at: null });
    entries++;
  }
}
writeFileSync(output, out.join('\n') + '\n');
console.log(`${people} people, ${programs} program(s), ${entries} recorded statuses -> ${output}`);
