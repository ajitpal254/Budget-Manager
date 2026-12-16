// Money is stored in MongoDB as an integer number of cents, so sums and
// comparisons in aggregations are exact. Application code and the API keep
// working in decimal units: the schema setter converts on the way in and the
// getter on the way out.
//
// shortcut: single implicit currency with 2 decimal places; a multi-currency
// feature must store the currency (and its minor-unit exponent) per record.

// Largest accepted amount, in cents ($1,000,000,000.00). Keeps every sum well
// inside Number's exact-integer range.
const MAX_CENTS = 100_000_000_000;

// Decimal -> integer cents. Non-numeric input becomes NaN so Mongoose's cast
// step rejects it (a 400, not a silently wrong amount). null/undefined pass
// through so `required` still reports a missing field.
const toCents = (value) => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' && value.trim() === '') return NaN;
  const n = Number(value);
  // toPrecision(15) strips binary noise first: 1.005 * 100 is 100.49999999999999.
  return Number.isFinite(n) ? Math.round(Number((n * 100).toPrecision(15))) : NaN;
};

// Integer cents -> decimal. Dividing an integer by 100 yields the nearest
// double to the two-decimal value, so it prints and re-parses as written.
const fromCents = (cents) =>
  typeof cents === 'number' ? cents / 100 : cents;

// Schema definition for a money field. `min` is expressed in cents.
const moneyField = ({ required, minCents = 1, label = 'Amount' } = {}) => ({
  type: Number,
  ...(required ? { required: [true, required] } : {}),
  default: undefined,
  set: toCents,
  get: fromCents,
  min: [minCents, minCents > 0 ? `${label} must be greater than zero` : `${label} cannot be negative`],
  max: [MAX_CENTS, `${label} is too large`]
});

// Both options matter: without getters the API would leak raw cents.
// virtuals:false keeps responses identical to before (no extra `id`).
const moneyJson = { getters: true, virtuals: false };

module.exports = { toCents, fromCents, moneyField, moneyJson, MAX_CENTS };
