const Transaction = require('../models/Transaction');
const { dedupeKey } = require('./csvImport');

const DAY_MS = 86400000;

// Inserts validated rows for a user, skipping any that already exist (same
// day, description, category, type and amount) and duplicates within the
// batch itself. Returns { imported, duplicates }.
const importRows = async (userId, rows) => {
  if (!rows.length) return { imported: 0, duplicates: 0 };
  const times = rows.map((r) => r.date.getTime());
  // Not lean: the amount getter turns stored cents back into decimals.
  const existing = await Transaction.find({
    userId,
    date: { $gte: new Date(Math.min(...times) - DAY_MS), $lte: new Date(Math.max(...times) + DAY_MS) }
  }).select('date description category type amount');
  const seen = new Set(existing.map(dedupeKey));
  const fresh = [];
  for (const r of rows) {
    const k = dedupeKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    fresh.push({ ...r, userId });
  }
  if (fresh.length) await Transaction.insertMany(fresh);
  return { imported: fresh.length, duplicates: rows.length - fresh.length };
};

module.exports = { importRows };
