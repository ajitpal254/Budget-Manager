// Pure parser for OCR'd bank/card statements and bills — no DOM, no network,
// safe to import in node tests. Best effort: it proposes rows and the user
// reviews every one before anything is saved.
//
// A statement line looks like:  <date> [<posting date>] <description> <amount> [<balance>]
// A bill has no such lines, so it falls back to the single-receipt parser.

import { parseReceiptText, guessCategory } from './receiptParser.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';

// Anchored at the start of a line; first match wins, so longer forms come first.
const DATE_PATTERNS = [
  { re: new RegExp('^(\\d{4})[/\\-.](\\d{1,2})[/\\-.](\\d{1,2})(?!\\d)'), parse: (m) => ({ y: +m[1], m: +m[2], d: +m[3] }) },
  { re: new RegExp(`^${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)`, 'i'), parse: (m) => ({ y: +m[3], m: MONTHS[m[1].toLowerCase()], d: +m[2] }) },
  { re: new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\s+(\\d{4})(?!\\d)`, 'i'), parse: (m) => ({ y: +m[3], m: MONTHS[m[2].toLowerCase()], d: +m[1] }) },
  { re: new RegExp(`^${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d/])`, 'i'), parse: (m) => ({ m: MONTHS[m[1].toLowerCase()], d: +m[2] }) },
  { re: new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}(?!\\s*\\d{4})`, 'i'), parse: (m) => ({ m: MONTHS[m[2].toLowerCase()], d: +m[1] }) },
  { re: /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})(?!\d)/, numeric: true },
  { re: /^(\d{1,2})[/\-.](\d{1,2})(?![\d/\-.])/, numeric: true, noYear: true }
];

// Optional sign/parenthesis, optional $, digits with thousands separators and
// exactly two decimals, optional trailing CR/DR or minus.
const MONEY_RE = /([-+(]?)\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(\)?)(?:\s*(CR|DR|-))?(?![\d.])/gi;

// Header, summary and balance lines are not transactions.
const SKIP_RE = /\b(opening|closing|previous|new|starting|ending|brought forward|carried forward)\s+balance\b|\bbalance\s+(forward|brought|carried)\b|\btotals?\b|\bsub-?total\b|\bpage\s+\d|\bstatement\s+(date|period)\b|\bminimum\s+payment\b|\bcredit\s+limit\b|\bavailable\s+(credit|balance)\b/i;

const INCOME_RE = /\b(deposit|payroll|salary|direct\s*dep|refund|reversal|interest\s+(paid|earned|credit)|cash\s*back|reimburse|e-?transfer\s+(received|from)|payment\s+(received|thank)|transfer\s+in|credit)\b/i;

const pad2 = (n) => String(n).padStart(2, '0');

// Real-calendar check (rejects Feb 30, month 13).
function isoDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

const toISO = (date) => `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;

// Which numeric order does this document use? Any date with a first field > 12
// proves day-first; any with a second field > 12 proves month-first.
function detectDateOrder(lines) {
  let dmy = false, mdy = false;
  for (const line of lines) {
    const m = line.match(/^(\d{1,2})[/\-.](\d{1,2})(?:[/\-.]\d{2,4})?(?!\d)/);
    if (!m) continue;
    if (+m[1] > 12 && +m[2] <= 12) dmy = true;
    if (+m[2] > 12 && +m[1] <= 12) mdy = true;
  }
  return dmy && !mdy ? 'dmy' : 'mdy';
}

// Reads one date off the front of `line`. Returns { y, m, d, rest } or null.
function takeDate(line, order, today) {
  for (const p of DATE_PATTERNS) {
    const m = line.match(p.re);
    if (!m) continue;
    let parts;
    if (p.numeric) {
      const a = +m[1], b = +m[2];
      let y = p.noYear ? undefined : +m[3];
      if (y !== undefined && y < 100) y = 2000 + y;
      parts = order === 'dmy' ? { y, m: b, d: a } : { y, m: a, d: b };
    } else {
      parts = p.parse(m);
    }
    let { y } = parts;
    const rest = line.slice(m[0].length).trim();
    if (y === undefined) {
      // No year printed: use this year, or last year if that lands in the future
      // (a December statement read in January).
      y = today.getUTCFullYear();
      const guess = isoDate(y, parts.m, parts.d);
      if (guess && new Date(`${guess}T00:00:00Z`) > new Date(today.getTime() + 86400000)) y -= 1;
    }
    const iso = isoDate(y, parts.m, parts.d);
    return iso ? { iso, rest } : null;
  }
  return null;
}

function parseMoneyTokens(text) {
  const tokens = [];
  for (const m of text.matchAll(MONEY_RE)) {
    const [, sign, whole, cents, closeParen, suffix] = m;
    const value = Number(`${whole.replace(/,/g, '')}.${cents}`);
    const s = (suffix || '').toUpperCase();
    tokens.push({
      index: m.index,
      value,
      negative: sign === '-' || (sign === '(' && closeParen === ')') || s === 'DR' || s === '-',
      positive: sign === '+' || s === 'CR'
    });
  }
  return tokens;
}

function cleanDescription(text) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:*.,|]+|[\s\-–—:*.,|$]+$/g, '')
    .slice(0, 100)
    .trim();
}

/**
 * @param {string} text OCR output
 * @param {{ today?: Date, dateOrder?: 'auto'|'mdy'|'dmy' }} [opts]
 * @returns {{ rows: Array<{date:string, description:string, amount:number, type:'income'|'expense', category:string}>,
 *             kind: 'statement'|'bill'|'none', dateOrder: 'mdy'|'dmy', skipped: number }}
 *          skipped = lines that started with a date but had no usable amount.
 */
export function parseStatementText(text, { today = new Date(), dateOrder = 'auto' } = {}) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const order = dateOrder === 'auto' ? detectDateOrder(lines) : dateOrder;
  const rows = [];
  let skipped = 0;

  for (const line of lines) {
    if (SKIP_RE.test(line)) continue;
    const first = takeDate(line, order, today);
    if (!first) continue;
    // Card statements print a transaction date and a posting date.
    const second = takeDate(first.rest, order, today);
    const body = second ? second.rest : first.rest;

    const tokens = parseMoneyTokens(body);
    if (!tokens.length) { skipped += 1; continue; }
    // [amount, balance] when a running balance is printed; otherwise [amount].
    const amountToken = tokens.length >= 2 ? tokens[tokens.length - 2] : tokens[0];
    const description = cleanDescription(body.slice(0, tokens[0].index));
    if (!/[a-z]{2}/i.test(description) || amountToken.value <= 0) { skipped += 1; continue; }

    const type = amountToken.negative ? 'expense'
      : amountToken.positive || INCOME_RE.test(description) ? 'income'
      : 'expense';
    rows.push({
      date: first.iso,
      description,
      amount: amountToken.value,
      type,
      category: guessCategory(description, description) || 'Other'
    });
  }
  if (rows.length) return { rows, kind: 'statement', dateOrder: order, skipped };

  // No statement lines: treat as a single bill / receipt.
  const bill = parseReceiptText(text);
  if (bill.amount != null) {
    return {
      rows: [{
        date: bill.date || toISO(today),
        description: cleanDescription(bill.merchant || 'Bill'),
        amount: bill.amount,
        type: 'expense',
        category: bill.category || 'Bills'
      }],
      kind: 'bill', dateOrder: order, skipped
    };
  }
  return { rows: [], kind: 'none', dateOrder: order, skipped };
}
