process.env.LOG_LEVEL = 'silent'; // keep test output readable (must precede requiring the app)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../app');
const Transaction = require('../models/Transaction');
const RecurringTransaction = require('../models/RecurringTransaction');
const { runDueRecurring } = require('../lib/recurring');
const { startDb, stopDb, newClient, registerUser } = require('./helpers/api');

before(startDb);
after(stopDb);

const tx = (over = {}) => ({ description: 'Coffee', amount: 3.5, type: 'expense', category: 'Food', date: '2026-03-10', ...over });

test('mutations without a CSRF token are rejected', async () => {
  const res = await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'x' });
  assert.equal(res.status, 403);
});

test('protected routes require a session', async () => {
  for (const path of ['/api/transactions', '/api/budgets', '/api/goals', '/api/recurring', '/api/summary', '/api/auth/me']) {
    assert.equal((await request(app).get(path)).status, 401, path);
  }
});

test('register, me, logout, login round trip', async () => {
  const { client, email, password } = await registerUser(app, 'Round');
  assert.equal((await client.get('/api/auth/me')).body.user.email, email);

  const out = await client.post('/api/auth/logout');
  assert.equal(out.status, 200);
  assert.equal((await client.get('/api/auth/me')).status, 401);

  const fresh = await newClient(app);
  const bad = await fresh.post('/api/auth/login').send({ email, password: 'wrong-password-123' });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error, 'Invalid email or password');
  const good = await fresh.post('/api/auth/login').send({ email, password });
  assert.equal(good.status, 200);
});

test('register rejects short passwords and non-string input', async () => {
  const c = await newClient(app);
  assert.equal((await c.post('/api/auth/register').send({ name: 'x', email: 'short@example.com', password: 'short' })).status, 400);
  assert.equal((await c.post('/api/auth/register').send({ name: 'x', email: { $ne: '' }, password: 'long-enough-password' })).status, 400);
});

test('validation problems are 400, malformed ids are 404', async () => {
  const { client } = await registerUser(app, 'Valid');
  const zero = await client.post('/api/transactions').send(tx({ amount: 0 }));
  assert.equal(zero.status, 400);
  assert.match(zero.body.error, /greater than zero/);
  assert.equal((await client.delete('/api/transactions/not-an-id')).status, 404);
  assert.equal((await client.post('/api/budgets').send({ category: 'Food', limit: 'abc' })).status, 400);
});

test("users cannot read or change each other's data", async () => {
  const alice = await registerUser(app, 'Alice');
  const mallory = await registerUser(app, 'Mallory');

  const t = (await alice.client.post('/api/transactions').send(tx())).body._id;
  const b = (await alice.client.post('/api/budgets').send({ category: 'Food', limit: 100 })).body._id;
  const g = (await alice.client.post('/api/goals').send({ name: 'Bike', target: 500 })).body._id;
  const r = (await alice.client.post('/api/recurring').send({
    type: 'expense', description: 'Rent', amount: 10, category: 'Home', frequency: 'monthly', nextRunDate: '2099-01-01'
  })).body._id;
  assert.ok(t && b && g && r);

  const attempts = [
    mallory.client.put(`/api/transactions/${t}`).send(tx({ description: 'pwned' })),
    mallory.client.delete(`/api/transactions/${t}`),
    mallory.client.get(`/api/transactions/${t}/receipt`),
    mallory.client.delete(`/api/budgets/${b}`),
    mallory.client.patch(`/api/budgets/${b}`).send({ rollover: true }),
    mallory.client.put(`/api/goals/${g}`).send({ name: 'pwned', target: 1 }),
    mallory.client.delete(`/api/goals/${g}`),
    mallory.client.patch(`/api/recurring/${r}`).send({ active: false }),
    mallory.client.delete(`/api/recurring/${r}`),
  ];
  for (const res of await Promise.all(attempts)) assert.equal(res.status, 404);

  // Alice's data is intact and invisible to Mallory.
  assert.equal((await alice.client.get('/api/transactions')).body[0].description, 'Coffee');
  assert.deepEqual((await mallory.client.get('/api/transactions')).body, []);
  assert.deepEqual((await mallory.client.get('/api/budgets')).body, []);
});

test('changing password signs out other sessions', async () => {
  const u = await registerUser(app, 'Pw');
  const other = await newClient(app);
  await other.post('/api/auth/login').send({ email: u.email, password: u.password });
  assert.equal((await other.get('/api/auth/me')).status, 200);

  const res = await u.client.post('/api/user/change-password').send({ currentPassword: u.password, newPassword: 'another-long-password' });
  assert.equal(res.status, 200);
  assert.equal(res.body.otherSessionsClosed, 1);
  assert.equal((await other.get('/api/auth/me')).status, 401);
  assert.equal((await u.client.get('/api/auth/me')).status, 200);
});

test('CSV and scanned-row imports skip duplicates and report bad rows', async () => {
  const { client } = await registerUser(app, 'Csv');
  const csv = 'date,description,category,type,amount\n2026-01-05,Coffee,Food,expense,3.50\n2026-01-06,Pay,Salary,income,1000\nbad,Oops,Food,expense,1\n';
  const first = await client.post('/api/transactions/import').send({ csv });
  assert.equal(first.status, 201);
  assert.deepEqual([first.body.imported, first.body.duplicates, first.body.invalid], [2, 0, 1]);
  const again = await client.post('/api/transactions/import').send({ csv });
  assert.deepEqual([again.body.imported, again.body.duplicates], [0, 2]);
  assert.equal((await client.post('/api/transactions/import').send({ csv: 'a,b\n1,2' })).status, 400);

  // Scan flow (import-rows) shares the validation and dedupe rules.
  const row = { date: '2026-02-01', description: 'Tim Hortons', category: 'Dining', type: 'expense', amount: 4.35 };
  const scan = await client.post('/api/transactions/import-rows').send({
    rows: [row, { ...row, description: 'Pay', category: 'Salary', type: 'income', amount: 2500 }, { ...row, amount: -1 }, 'junk']
  });
  assert.equal(scan.status, 201);
  assert.deepEqual([scan.body.imported, scan.body.duplicates, scan.body.invalid], [2, 0, 2]);
  assert.deepEqual(scan.body.errors.map((e) => e.line), [3, 4]);

  const scanAgain = await client.post('/api/transactions/import-rows').send({ rows: [row] });
  assert.deepEqual([scanAgain.body.imported, scanAgain.body.duplicates], [0, 1]);

  // A row imported through the scan flow is a duplicate for the CSV import too.
  const csvOfScanned = 'date,description,category,type,amount\n2026-02-01,Tim Hortons,Dining,expense,4.35\n';
  assert.equal((await client.post('/api/transactions/import').send({ csv: csvOfScanned })).body.duplicates, 1);

  // Imported amounts are stored as cents and read back exactly.
  const feb = (await client.get('/api/summary?month=2026-02')).body;
  assert.deepEqual([feb.expense, feb.income], [4.35, 2500]);

  assert.equal((await client.post('/api/transactions/import-rows').send({ rows: [] })).status, 400);
  assert.equal((await client.post('/api/transactions/import-rows').send({ rows: 'x' })).status, 400);
  assert.equal((await client.post('/api/transactions/import-rows').send({ rows: [{ ...row, amount: -1 }] })).status, 400);
  const unauth = await request(app).post('/api/transactions/import-rows').send({ rows: [row] });
  assert.equal(unauth.status, 403); // no CSRF token, rejected before auth
});

test('summary totals one month, in the database', async () => {
  const { client } = await registerUser(app, 'Sum');
  await client.post('/api/transactions').send(tx({ amount: 10, date: '2026-04-02' }));
  await client.post('/api/transactions').send(tx({ amount: 5.25, category: 'Fun', date: '2026-04-20' }));
  await client.post('/api/transactions').send(tx({ amount: 2000, type: 'income', category: 'Pay', date: '2026-04-01' }));
  await client.post('/api/transactions').send(tx({ amount: 99, date: '2026-05-01' })); // other month
  const { body } = await client.get('/api/summary?month=2026-04');
  assert.equal(body.income, 2000);
  assert.equal(body.expense, 15.25);
  assert.equal(body.net, 1984.75);
  assert.deepEqual(body.byCategory.map((c) => c.category), ['Food', 'Fun']);
});

test('concurrent recurring runs create each occurrence once', async () => {
  const { client, id } = await registerUser(app, 'Rec');
  const start = new Date(Date.now() - 3 * 7 * 86400000 - 3600000).toISOString(); // 4 weekly occurrences are due
  const created = await client.post('/api/recurring').send({
    type: 'expense', description: 'Gym', amount: 20, category: 'Health', frequency: 'weekly', nextRunDate: start
  });
  assert.equal(created.status, 201);

  await Promise.all([runDueRecurring(id), runDueRecurring(id), runDueRecurring(id)]);
  const count = await Transaction.countDocuments({ userId: id, description: 'Gym' });
  assert.equal(count, 4);
  const entry = await RecurringTransaction.findById(created.body._id);
  assert.ok(entry.nextRunDate > new Date());
});
