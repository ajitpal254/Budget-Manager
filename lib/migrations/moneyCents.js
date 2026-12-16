// One-time migration: money fields move from decimal dollars to integer cents
// (see lib/money.js).
//
// Safety properties:
// - Raw collection writes (no Mongoose setters), so values are converted once.
// - Each converted document is flagged in the same atomic update, and only
//   unflagged documents are matched. A crash mid-run or a concurrent run
//   therefore resumes cleanly and can never convert a document twice.
// - A `migrations` marker makes later startups skip all of it. Documents
//   created afterwards (already in cents, unflagged) are never touched.
// shortcut: assumes a single app instance. During a rolling deploy the old
// instance still writes decimals; deploy at a quiet moment, and take a backup
// first (the app cannot undo this).

const mongoose = require('mongoose');
const logger = require('../logger');

const MARKER_ID = 'money-cents';
const FLAG = '_moneyInCents';

// Model -> money fields. Collection names come from the models, not strings.
const targets = () => [
  [require('../../models/Transaction'), ['amount']],
  [require('../../models/Budget'), ['limit']],
  [require('../../models/Goal'), ['target', 'current']],
  [require('../../models/RecurringTransaction'), ['amount']]
];

// Pipeline stage: numeric field -> round(field * 100); anything else (missing,
// null, a string) is left exactly as it was.
const toCentsExpr = (field) => ({
  $cond: [{ $isNumber: `$${field}` }, { $round: [{ $multiply: [`$${field}`, 100] }, 0] }, `$${field}`]
});

const migrateMoneyToCents = async (db = mongoose.connection.db) => {
  const markers = db.collection('migrations');
  if (await markers.findOne({ _id: MARKER_ID })) return { skipped: true };

  const converted = {};
  for (const [Model, fields] of targets()) {
    const set = Object.fromEntries(fields.map((f) => [f, toCentsExpr(f)]));
    const res = await Model.collection.updateMany(
      { [FLAG]: { $ne: true } },
      [{ $set: { ...set, [FLAG]: true } }]
    );
    converted[Model.collection.name] = res.modifiedCount;
  }

  await markers.insertOne({ _id: MARKER_ID, at: new Date(), converted }).catch((err) => {
    if (err.code !== 11000) throw err; // another instance finished first
  });
  logger.info({ converted }, 'Migration: money fields converted to integer cents');
  return { skipped: false, converted };
};

module.exports = { migrateMoneyToCents, MARKER_ID, FLAG };
