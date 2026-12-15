const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseCsv, parseTransactionsCsv, dedupeKey } = require('../lib/csvImport');

test('parseCsv handles quotes, commas, newlines, BOM, CRLF', () => {
  const t = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n"l1\nl2",z\r\n');
  assert.deepEqual(t, [['a', 'b'], ['x, y', 'say "hi"'], ['l1\nl2', 'z']]);
});

test('parses export-format rows and reports bad ones with line numbers', () => {
  const { rows, errors } = parseTransactionsCsv(
    'date,description,category,type,amount\n' +
    '2026-01-05,Coffee,Food,expense,3.50\n' +
    '2026-01-06,Pay,Salary,income,1000\n' +
    'nope,Bad date,Food,expense,1\n' +
    '2026-01-07,Neg,Food,expense,-4\n' +
    '2026-01-08,Odd,Food,transfer,4\n'
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].amount, 3.5);
  assert.deepEqual(errors.map((e) => e.line), [4, 5, 6]);
});

test('requires all columns, any order', () => {
  assert.match(parseTransactionsCsv('date,amount\n1,2').errors[0].error, /Missing column/);
  const { rows } = parseTransactionsCsv('amount,type,category,description,date\n5,expense,Food,Tea,2026-02-01');
  assert.equal(rows.length, 1);
});

test('dedupeKey ignores case and time of day', () => {
  const a = { date: '2026-01-05T10:00:00Z', description: 'Coffee', category: 'Food', type: 'expense', amount: 3.5 };
  const b = { ...a, date: '2026-01-05T20:00:00Z', description: 'COFFEE', category: 'food' };
  assert.equal(dedupeKey(a), dedupeKey(b));
});
