// CSV import: parse the same format the export produces
// (date,description,category,type,amount) and validate rows.
// Pure functions, no DB, so they are easy to test.

const MAX_ROWS = 2000;

// RFC 4180 parser: quoted fields, doubled quotes, embedded commas/newlines.
const parseCsv = (text) => {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const src = String(text).replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
};

const HEADERS = ['date', 'description', 'category', 'type', 'amount'];

// Returns { rows: [{ date, description, category, type, amount }], errors: [{ line, error }] }.
const parseTransactionsCsv = (text) => {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], errors: [{ line: 1, error: 'File is empty.' }] };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const idx = Object.fromEntries(HEADERS.map((h) => [h, header.indexOf(h)]));
  const missing = HEADERS.filter((h) => idx[h] === -1);
  if (missing.length) return { rows: [], errors: [{ line: 1, error: `Missing column(s): ${missing.join(', ')}.` }] };
  if (table.length - 1 > MAX_ROWS) return { rows: [], errors: [{ line: 1, error: `Too many rows (max ${MAX_ROWS}).` }] };

  const rows = [], errors = [];
  table.slice(1).forEach((cells, n) => {
    const line = n + 2;
    const get = (h) => (cells[idx[h]] ?? '').trim();
    const date = new Date(get('date'));
    const type = get('type').toLowerCase();
    const amount = Number(get('amount'));
    const description = get('description');
    const category = get('category');
    let error = null;
    if (Number.isNaN(date.getTime())) error = 'Invalid date.';
    else if (!['income', 'expense'].includes(type)) error = 'Type must be income or expense.';
    else if (!Number.isFinite(amount) || amount <= 0) error = 'Amount must be a positive number.';
    else if (!description || description.length > 100) error = 'Description must be 1-100 characters.';
    else if (!category || category.length > 50) error = 'Category must be 1-50 characters.';
    if (error) errors.push({ line, error });
    else rows.push({ date, description, category, type, amount });
  });
  return { rows, errors };
};

// Stable identity used to skip rows that already exist.
const dedupeKey = (r) =>
  [new Date(r.date).toISOString().slice(0, 10), r.description.toLowerCase(), r.category.toLowerCase(), r.type, Number(r.amount).toFixed(2)].join('|');

module.exports = { parseCsv, parseTransactionsCsv, dedupeKey, MAX_ROWS };
