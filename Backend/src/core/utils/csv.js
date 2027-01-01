/**
 * Minimal RFC 4180 CSV utilities.
 * - Export neutralises spreadsheet formula injection (cells starting with =, +, -, "at", tab or CR).
 * - Import parser handles quoted fields, escaped quotes and CRLF line endings.
 */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCell(value) {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsvRow(values) {
  return values.map(escapeCell).join(',');
}

function toCsv(columns, rows) {
  const header = toCsvRow(columns.map((column) => column.label));
  const body = rows.map((row) => toCsvRow(columns.map((column) => column.value(row))));
  return `﻿${[header, ...body].join('\r\n')}`;
}

function parseCsv(text, { maxRows = 5000 } = {}) {
  const input = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
      if (rows.length > maxRows + 1) throw new Error(`CSV exceeds the ${maxRows} row limit`);
    } else {
      field += char;
    }
  }
  if (inQuotes) throw new Error('CSV contains an unterminated quoted field');
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);

  if (rows.length === 0) return { headers: [], records: [] };
  const headers = rows[0].map((header) => header.trim());
  const records = rows.slice(1).map((cells) =>
    Object.fromEntries(headers.map((header, index) => [header, (cells[index] ?? '').trim()]))
  );
  return { headers, records };
}

module.exports = { toCsv, toCsvRow, parseCsv, escapeCell };
