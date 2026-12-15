const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rateLimitMiddleware, parseCookies } = require('../middleware/auth');
const errorHandler = require('../middleware/errorHandler');
const User = require('../models/User');
const RecurringTransaction = require('../models/RecurringTransaction');
const Transaction = require('../models/Transaction');
const { runDueRecurring } = require('../lib/recurring');

const mockRes = () => {
  const r = { code: 200 };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
};
const hit = (mw, ip) => { const res = mockRes(); let passed = false; mw({ ip }, res, () => { passed = true; }); return { res, passed }; };

test('limiters keep independent counts (login limit no longer eats the global budget)', () => {
  const global = rateLimitMiddleware(150);
  const login = rateLimitMiddleware(2);
  for (let i = 0; i < 20; i++) assert.ok(hit(global, '1.1.1.1').passed);
  assert.ok(hit(login, '1.1.1.1').passed);
  assert.ok(hit(login, '1.1.1.1').passed);
  const blocked = hit(login, '1.1.1.1');
  assert.equal(blocked.passed, false);
  assert.equal(blocked.res.code, 429);
  assert.ok(hit(login, '2.2.2.2').passed); // other IP unaffected
});

test('parseCookies has no prototype', () => {
  const c = parseCookies('a=1; __proto__=x');
  assert.equal(Object.getPrototypeOf(c), null);
  assert.equal(c.a, '1');
});

test('errorHandler maps mongoose validation/cast errors to 4xx', () => {
  let res = mockRes();
  errorHandler({ name: 'ValidationError', errors: { amount: { message: 'Amount must be greater than zero' } } }, { }, res);
  assert.equal(res.code, 400);
  assert.equal(res.body.error, 'Amount must be greater than zero');

  res = mockRes();
  errorHandler({ name: 'CastError', path: '_id' }, {}, res);
  assert.equal(res.code, 404);

  res = mockRes();
  errorHandler({ name: 'CastError', path: 'amount' }, {}, res);
  assert.equal(res.code, 400);

  res = mockRes();
  errorHandler({ type: 'entity.parse.failed' }, {}, res);
  assert.equal(res.code, 400);

  res = mockRes();
  errorHandler(new Error('boom'), { log: { error() {} } }, res);
  assert.equal(res.code, 500);
  assert.equal(res.body.error, 'An internal server error occurred.');
});

test('email validation accepts long TLDs, rejects junk', () => {
  const [re] = User.schema.path('email').options.match;
  for (const ok of ['a@b.info', 'a@b.photography', 'first.last@sub.example.co.uk', 'a+tag@b.io']) assert.ok(re.test(ok), ok);
  for (const bad of ['a@b', 'a b@c.com', '@b.com', 'a@b.c']) assert.ok(!re.test(bad), bad);
});

test('runDueRecurring: entry lost in the claim race creates no transactions', async () => {
  const origFind = RecurringTransaction.find;
  const origClaim = RecurringTransaction.findOneAndUpdate;
  const origInsert = Transaction.insertMany;
  const due = new Date(Date.now() - 2 * 86400000);
  const entry = { _id: 'r1', userId: 'u1', type: 'expense', description: 'Rent', amount: 5, category: 'Home', frequency: 'weekly', nextRunDate: due };
  let inserted = 0;
  RecurringTransaction.find = async () => [entry];
  Transaction.insertMany = async (docs) => { inserted += docs.length; };
  try {
    RecurringTransaction.findOneAndUpdate = async () => null; // another request won
    assert.equal(await runDueRecurring('u1'), 0);
    assert.equal(inserted, 0);
    RecurringTransaction.findOneAndUpdate = async () => entry; // we won
    assert.equal(await runDueRecurring('u1'), 1);
    assert.equal(inserted, 1);
  } finally {
    RecurringTransaction.find = origFind;
    RecurringTransaction.findOneAndUpdate = origClaim;
    Transaction.insertMany = origInsert;
  }
});

test('receipt signature must match declared type', () => {
  const { validateReceiptUpload } = require('../lib/receipts');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(validateReceiptUpload({ mimetype: 'image/png', size: 13, buffer: png }).ok, true);
  const svgAsPng = Buffer.from('<svg onload=alert(1)></svg>');
  assert.equal(validateReceiptUpload({ mimetype: 'image/png', size: svgAsPng.length, buffer: svgAsPng }).ok, false);
});

test('keyed limiter limits per key and skips null keys', () => {
  const mw = rateLimitMiddleware(1, 60000, (req) => req.key);
  const run = (key) => { const res = mockRes(); let passed = false; mw({ key }, res, () => { passed = true; }); return passed; };
  assert.equal(run('a'), true);
  assert.equal(run('a'), false);
  assert.equal(run('b'), true);
  assert.equal(run(null), true);
  assert.equal(run(null), true);
});
