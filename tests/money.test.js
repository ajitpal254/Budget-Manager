process.env.LOG_LEVEL = 'silent';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { toCents, fromCents, MAX_CENTS } = require('../lib/money');
const { migrateMoneyToCents, FLAG } = require('../lib/migrations/moneyCents');
const Transaction = require('../models/Transaction');
const Budget = require('../models/Budget');
const Goal = require('../models/Goal');
const RecurringTransaction = require('../models/RecurringTransaction');
const app = require('../app');
const { startDb, stopDb, registerUser } = require('./helpers/api');

before(startDb);
after(stopDb);

test('toCents rounds to the nearest cent and rejects non-numbers', () => {
  assert.equal(toCents(19.99), 1999);
  assert.equal(toCents(0.1 + 0.2), 30); // 0.30000000000000004
  assert.equal(toCents('12.5'), 1250);
  assert.equal(toCents(1.005), 101);
  assert.equal(toCents(undefined), undefined);
  for (const bad of ['abc', '', '  ', NaN, Infinity, {}]) assert.ok(Number.isNaN(toCents(bad)), String(bad));
  assert.equal(fromCents(1999), 19.99);
  assert.equal(fromCents(undefined), undefined);
});

test('values are stored as integer cents and read back as decimals', async () => {
  const userId = new mongoose.Types.ObjectId();
  const t = await Transaction.create({ userId, description: 'x', amount: 19.99, type: 'expense', category: 'c' });
  assert.equal(t.amount, 19.99);
  assert.equal((await Transaction.collection.findOne({ _id: t._id })).amount, 1999);
  assert.equal(JSON.parse(JSON.stringify(t)).amount, 19.99);
  assert.ok(!('id' in JSON.parse(JSON.stringify(t))), 'no extra id virtual in responses');

  const b = await Budget.findOneAndUpdate({ userId, category: 'c' }, { limit: 250.5 }, { upsert: true, new: true, runValidators: true });
  assert.equal(b.limit, 250.5);
  assert.equal((await Budget.collection.findOne({ _id: b._id })).limit, 25050);

  const g = await Goal.create({ userId, name: 'g', target: 100 });
  assert.equal(g.current, 0);
  const g2 = await Goal.findOneAndUpdate({ _id: g._id }, { current: 33.33 }, { new: true, runValidators: true });
  assert.equal(g2.current, 33.33);
  assert.equal((await Goal.collection.findOne({ _id: g._id })).current, 3333);
});

test('validation: sub-cent, zero, negative and absurd amounts are rejected', async () => {
  const userId = new mongoose.Types.ObjectId();
  const base = { userId, description: 'x', type: 'expense', category: 'c' };
  for (const amount of [0, 0.004, -5, 'abc', MAX_CENTS]) {
    await assert.rejects(Transaction.create({ ...base, amount }), String(amount));
  }
  await Transaction.create({ ...base, amount: 0.01 });
  await assert.rejects(Goal.create({ userId, name: 'g', target: 5, current: -1 }));
});

test('API sums are exact: 0.1 + 0.2 == 0.3', async () => {
  const { client } = await registerUser(app, 'Exact');
  const day = '2026-06-10';
  for (const amount of [0.1, 0.2]) {
    await client.post('/api/transactions').send({ description: 'x', amount, type: 'expense', category: 'Food', date: day });
  }
  const { body } = await client.get('/api/summary?month=2026-06');
  assert.equal(body.expense, 0.3);
  assert.equal(body.byCategory[0].total, 0.3);
  const list = (await client.get('/api/transactions')).body;
  assert.deepEqual(list.map((t) => t.amount).sort(), [0.1, 0.2]);
  assert.equal((await client.post('/api/transactions').send({ description: 'x', amount: 'abc', type: 'expense', category: 'c' })).status, 400);
});

// --- migration ---

const wipe = () => Promise.all([
  Transaction.deleteMany({}), Budget.deleteMany({}), Goal.deleteMany({}), RecurringTransaction.deleteMany({}),
  mongoose.connection.db.collection('migrations').deleteMany({})
]);

const seedLegacy = async () => {
  const userId = new mongoose.Types.ObjectId();
  // Raw inserts: bypass the setters, exactly like pre-migration documents.
  const tx = (await Transaction.collection.insertMany([
    { userId, description: 'a', amount: 19.99, type: 'expense', category: 'c', date: new Date() },
    { userId, description: 'b', amount: 0.1 + 0.2, type: 'income', category: 'c', date: new Date() }
  ])).insertedIds;
  const budget = (await Budget.collection.insertOne({ userId, category: 'c', limit: 250.5 })).insertedId;
  const goalFull = (await Goal.collection.insertOne({ userId, name: 'g', target: 1000, current: 12.34 })).insertedId;
  const goalNoCurrent = (await Goal.collection.insertOne({ userId, name: 'g2', target: 5 })).insertedId;
  const rec = (await RecurringTransaction.collection.insertOne({
    userId, type: 'expense', description: 'r', amount: 9.99, category: 'c', frequency: 'monthly', nextRunDate: new Date()
  })).insertedId;
  return { tx, budget, goalFull, goalNoCurrent, rec };
};

test('migration converts every money field once', async () => {
  await wipe();
  const ids = await seedLegacy();
  const res = await migrateMoneyToCents();
  assert.equal(res.skipped, false);

  const raw = (M, id) => M.collection.findOne({ _id: id });
  assert.equal((await raw(Transaction, ids.tx[0])).amount, 1999);
  assert.equal((await raw(Transaction, ids.tx[1])).amount, 30);
  assert.equal((await raw(Budget, ids.budget)).limit, 25050);
  const g = await raw(Goal, ids.goalFull);
  assert.deepEqual([g.target, g.current], [100000, 1234]);
  const g2 = await raw(Goal, ids.goalNoCurrent);
  assert.equal(g2.target, 500);
  assert.ok(!('current' in g2), 'absent field stays absent');
  assert.equal((await raw(RecurringTransaction, ids.rec)).amount, 999);
  assert.equal((await raw(Transaction, ids.tx[0]))[FLAG], true);

  // Mongoose now reads the same values as decimals.
  assert.equal((await Transaction.findById(ids.tx[0])).amount, 19.99);
  assert.equal((await Goal.findById(ids.goalFull)).current, 12.34);
});

test('migration is a no-op the second time, even with newer unflagged documents', async () => {
  await wipe();
  await seedLegacy();
  await migrateMoneyToCents();
  const fresh = await Transaction.create({ userId: new mongoose.Types.ObjectId(), description: 'new', amount: 5, type: 'expense', category: 'c' });
  assert.equal((await migrateMoneyToCents()).skipped, true);
  assert.equal((await Transaction.collection.findOne({ _id: fresh._id })).amount, 500); // not 50000
});

test('an interrupted migration resumes without double-converting', async () => {
  await wipe();
  const ids = await seedLegacy();
  // Simulate a crash after the first document: converted and flagged, no marker.
  await Transaction.collection.updateOne({ _id: ids.tx[0] }, { $set: { amount: 1999, [FLAG]: true } });
  await migrateMoneyToCents();
  assert.equal((await Transaction.collection.findOne({ _id: ids.tx[0] })).amount, 1999);
  assert.equal((await Transaction.collection.findOne({ _id: ids.tx[1] })).amount, 30);
});

test('concurrent migration runs convert each document exactly once', async () => {
  await wipe();
  const ids = await seedLegacy();
  await Promise.all([migrateMoneyToCents(), migrateMoneyToCents(), migrateMoneyToCents()]);
  assert.equal((await Transaction.collection.findOne({ _id: ids.tx[0] })).amount, 1999);
  assert.equal((await Budget.collection.findOne({ _id: ids.budget })).limit, 25050);
});
