const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseStatementText } = require('../frontend/src/statementParser.js');

const TODAY = new Date('2026-11-20T12:00:00Z');
const parse = (text, opts) => parseStatementText(text, { today: TODAY, ...opts });

const BANK = `
ACME BANK  Chequing Account 1234
Statement period Oct 1 - Oct 31, 2026
Date        Description                 Withdrawals   Deposits    Balance
Opening balance                                                   1,200.00
10/02/2026  TIM HORTONS #123             4.35                     1,195.65
10/03/2026  PAYROLL ACME INC                           2,500.00   3,695.65
10/05/2026  RENT E-TRANSFER              1,450.00                 2,245.65
10/09/2026  SHELL GAS STATION            62.10                    2,183.55
Closing balance                                                   2,183.55
`;

test('bank statement: amount before balance, type from keywords, skips balance lines', () => {
  const { rows, kind } = parse(BANK);
  assert.equal(kind, 'statement');
  assert.deepEqual(rows.map((r) => [r.date, r.description, r.amount, r.type]), [
    ['2026-10-02', 'TIM HORTONS #123', 4.35, 'expense'],
    ['2026-10-03', 'PAYROLL ACME INC', 2500, 'income'],
    ['2026-10-05', 'RENT E-TRANSFER', 1450, 'expense'],
    ['2026-10-09', 'SHELL GAS STATION', 62.1, 'expense'],
  ]);
  assert.equal(rows[0].category, 'Dining');
  assert.equal(rows[3].category, 'Car');
});

test('card statement: two dates per line, no year, last year if it would be in the future', () => {
  const { rows } = parse(`
Dec 28 Dec 30 NETFLIX.COM 15.99
Nov 02 Nov 03 AMAZON MARKETPLACE $1,234.50
Nov 05 Nov 06 PAYMENT THANK YOU 500.00CR
`);
  assert.deepEqual(rows.map((r) => [r.date, r.amount, r.type]), [
    ['2025-12-28', 15.99, 'expense'],
    ['2026-11-02', 1234.5, 'expense'],
    ['2026-11-05', 500, 'income'],
  ]);
});

test('signs: minus, parentheses and DR are expenses; CR and plus are income', () => {
  const { rows } = parse(`
2026-03-01 ONE -20.00
2026-03-02 TWO (30.00)
2026-03-03 THREE 40.00 DR
2026-03-04 FOUR 50.00 CR
2026-03-05 FIVE +60.00
`);
  assert.deepEqual(rows.map((r) => r.type), ['expense', 'expense', 'expense', 'income', 'income']);
  assert.deepEqual(rows.map((r) => r.amount), [20, 30, 40, 50, 60]);
});

test('day-first documents are detected, and can be forced', () => {
  const text = '25/10/2026 TESCO 12.00\n03/11/2026 BOOTS 5.00';
  const auto = parse(text);
  assert.equal(auto.dateOrder, 'dmy');
  assert.deepEqual(auto.rows.map((r) => r.date), ['2026-10-25', '2026-11-03']);
  // Ambiguous on its own: month-first by default, day-first when asked.
  assert.equal(parse('03/11/2026 BOOTS 5.00').rows[0].date, '2026-03-11');
  assert.equal(parse('03/11/2026 BOOTS 5.00', { dateOrder: 'dmy' }).rows[0].date, '2026-11-03');
});

test('impossible dates and lines without an amount are skipped, not guessed', () => {
  const { rows, skipped } = parse('02/30/2026 BAD DATE 5.00\n10/02/2026 NO AMOUNT HERE\n10/03/2026 GOOD 7.00');
  assert.deepEqual(rows.map((r) => r.description), ['GOOD']);
  assert.equal(skipped, 1);
});

test('a bill with no transaction lines falls back to one row', () => {
  const { rows, kind } = parse(`
HYDRO ONE NETWORKS
Account 998877
Bill date: Oct 30, 2026
Amount due: $142.37
`);
  assert.equal(kind, 'bill');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].description, rows[0].amount, rows[0].date, rows[0].type], ['HYDRO ONE NETWORKS', 142.37, '2026-10-30', 'expense']);
});

test('garbage and empty input produce nothing and never throw', () => {
  for (const t of ['', '   ', null, undefined, '%%%% ???\n12 34', 'no numbers at all']) {
    const r = parse(t);
    assert.equal(r.rows.length, 0, String(t));
    assert.equal(r.kind, 'none');
  }
});

test('descriptions are trimmed and capped at 100 characters', () => {
  const { rows } = parse(`10/02/2026 ${'LONGNAME '.repeat(20)} 9.99`);
  assert.ok(rows[0].description.length <= 100);
});
