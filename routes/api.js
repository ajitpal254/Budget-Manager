const express = require('express');
const logger = require('../lib/logger');
const router = express.Router();
const crypto = require('crypto');
const multer = require('multer');

const Transaction = require('../models/Transaction');
const Budget = require('../models/Budget');
const Goal = require('../models/Goal');
const User = require('../models/User');
const Session = require('../models/Session');
const PushSubscription = require('../models/PushSubscription');
const RecurringTransaction = require('../models/RecurringTransaction');
const { sendPushToUser } = require('../lib/push');
const { hashToken } = require('../lib/tokens');
const { runDueRecurring, isValidFrequency } = require('../lib/recurring');
const { projectForecast } = require('../lib/forecast');
const { computeRollover, monthKey } = require('../lib/rollover');
const { sendDueBillReminders } = require('../lib/billReminders');
const { buildMonthlyReport } = require('../lib/monthlyReport');
const { parseTransactionsCsv, validateRow, MAX_ROWS: MAX_IMPORT_ROWS } = require('../lib/csvImport');
const { importRows } = require('../lib/importTransactions');
const { toCents, fromCents } = require('../lib/money');
const { parsePagination } = require('../lib/pagination');
const { validateReceiptUpload, MAX_RECEIPT_BYTES } = require('../lib/receipts');
const { authMiddleware, parseCookies, rateLimitMiddleware } = require('../middleware/auth');

// Helper wrapper for async routes to catch errors and pass to Express handler
const asyncHandler = fn => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// Cryptographic helpers
// OWASP recommends >= 310,000 iterations for PBKDF2-HMAC-SHA512.
const PBKDF2_ITERATIONS = 310000;
// Iteration count used before the hardening upgrade; kept so legacy hashes
// can still be verified (and upgraded on next successful login).
const LEGACY_PBKDF2_ITERATIONS = 1000;
// Async so a login burst never blocks the event loop (pbkdf2Sync did).
const pbkdf2 = require('util').promisify(crypto.pbkdf2);
const hashPassword = async (password, salt, iterations = PBKDF2_ITERATIONS) => {
  return (await pbkdf2(password, salt, iterations, 64, 'sha512')).toString('hex');
};

// Constant-time comparison so hash validity isn't leaked via response timing.
const safeHashEquals = (a, b) => {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

// Fixed salt used only to burn PBKDF2 time on the login not-found path, so
// response timing doesn't reveal whether an email is registered.
const DUMMY_SALT = '00000000000000000000000000000000';

const generateSalt = () => {
  return crypto.randomBytes(16).toString('hex');
};

const generateToken = () => {
  return crypto.randomBytes(32).toString('hex');
};

// Cookie utilities
const setAuthCookies = (res, sessionToken, csrfToken) => {
  const isProd = process.env.NODE_ENV === 'production';
  
  // In production the frontend is served from a different origin (e.g. Netlify)
  // than the API (e.g. Render), so cookies must be SameSite=None; Secure to be
  // sent with cross-origin fetch requests. 'lax' is fine (and safer) for the
  // same-origin local dev setup.
  const sameSite = isProd ? 'none' : 'lax';

  res.cookie('sessionToken', sessionToken, {
    httpOnly: true,
    secure: isProd,
    sameSite,
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  });

  res.cookie('csrfToken', csrfToken, {
    secure: isProd,
    sameSite,
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  });
};

const clearAuthCookies = (res) => {
  res.clearCookie('sessionToken');
  res.clearCookie('csrfToken');
};

// --- AUTH ROUTES ---

// GET /api/auth/csrf-token (Public endpoint to acquire token for login/register POSTs)
router.get('/auth/csrf-token', (req, res) => {
  const csrfToken = generateToken();
  const isProd = process.env.NODE_ENV === 'production';
  
  res.cookie('csrfToken', csrfToken, {
    secure: isProd,
    // Must match setAuthCookies: cross-origin frontend needs SameSite=None in prod.
    sameSite: isProd ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });

  res.json({ csrfToken });
});

// POST /api/auth/register
router.post('/auth/register', rateLimitMiddleware(10, 60 * 60 * 1000), asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  // Strict type verification to prevent NoSQL query injection attacks
  if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Invalid input format' });
  }

  // Validation
  if (!name.trim()) {
    return res.status(400).json({ error: 'Name is required' });
  }
  if (!email.trim()) {
    return res.status(400).json({ error: 'Email is required' });
  }
  if (password.length < 12) {
    return res.status(400).json({ error: 'Password must be at least 12 characters long' });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    return res.status(400).json({ error: 'Email is already registered' });
  }

  const salt = generateSalt();
  const hash = await hashPassword(password, salt);

  const newUser = new User({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash: hash,
    passwordSalt: salt,
    hashIterations: PBKDF2_ITERATIONS
  });
  await newUser.save();

  // Create session automatically upon registration
  const sessionToken = generateToken();
  const csrfToken = generateToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  const session = new Session({
    userId: newUser._id,
    token: hashToken(sessionToken),
    expiresAt
  });
  await session.save();

  setAuthCookies(res, sessionToken, csrfToken);

  res.status(201).json({
    user: {
      _id: newUser._id,
      name: newUser.name,
      email: newUser.email
    },
    message: 'Registered and signed in successfully'
  });
}));

// POST /api/auth/login
// Stricter per-route rate limit (10 attempts / 15 min / IP) on top of the
// global /api limiter, to slow credential stuffing.
router.post('/auth/login', rateLimitMiddleware(10, 15 * 60 * 1000),
  // Per-account limit too, so a botnet rotating IPs still can't brute-force one email.
  rateLimitMiddleware(10, 15 * 60 * 1000, (req) => typeof req.body?.email === 'string' ? `acct:${req.body.email.toLowerCase().trim()}` : null),
  asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Invalid input format' });
  }

  const user = await User.findOne({ email: email.toLowerCase().trim() });
  if (!user) {
    // Burn the same PBKDF2 cost as a real check so response time doesn't
    // reveal whether the email is registered. Generic error in both cases.
    await hashPassword(password, DUMMY_SALT);
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  // Verify against the iteration count this account's hash was created with,
  // so hashes made before the hardening upgrade still validate.
  const iterations = user.hashIterations || LEGACY_PBKDF2_ITERATIONS;
  const computedHash = await hashPassword(password, user.passwordSalt, iterations);
  if (!safeHashEquals(computedHash, user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  // Transparently upgrade legacy/weak hashes to the current iteration count
  // on successful login.
  if (iterations < PBKDF2_ITERATIONS) {
    user.passwordSalt = generateSalt();
    user.passwordHash = await hashPassword(password, user.passwordSalt);
    user.hashIterations = PBKDF2_ITERATIONS;
    await user.save();
  }

  const sessionToken = generateToken();
  const csrfToken = generateToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  const session = new Session({
    userId: user._id,
    token: hashToken(sessionToken),
    expiresAt
  });
  await session.save();

  setAuthCookies(res, sessionToken, csrfToken);

  // Fire-and-forget: materialize any due recurring transactions so the
  // dashboard reflects them on this fresh sign-in. Never blocks the response.
  runDueRecurring(user._id).catch(err =>
    logger.error({ err }, 'Recurring generation on login failed')
  );

  // Fire-and-forget: push a reminder for any recurring bill due in the next
  // 3 days (deduped to one per bill per day; honors the user's setting).
  sendDueBillReminders(user);

  res.json({
    user: {
      _id: user._id,
      name: user.name,
      email: user.email
    },
    message: 'Signed in successfully'
  });
}));

// POST /api/auth/logout
router.post('/auth/logout', asyncHandler(async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies['sessionToken'];
  if (token) {
    await Session.deleteOne({ token: hashToken(token) });
  }

  clearAuthCookies(res);
  res.json({ message: 'Signed out successfully' });
}));

// GET /api/auth/me
router.get('/auth/me', authMiddleware, asyncHandler(async (req, res) => {
  // On successful validation, generate and refresh CSRF cookie for safety
  const csrfToken = generateToken();
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('csrfToken', csrfToken, {
    secure: isProd,
    // Must match setAuthCookies: cross-origin frontend needs SameSite=None in prod.
    sameSite: isProd ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });

  res.json({ user: req.user });
}));

// --- TRANSACTIONS (SCOPED TO AUTH USER) ---

// Escape user input before embedding it in a RegExp.
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get('/transactions', authMiddleware, asyncHandler(async (req, res) => {
  const { page: pageRaw, limit: limitRaw, search, type, category } = req.query;

  // Materialize due recurring transactions first so dashboard aggregates and
  // the ledger reflect them. Failures must never break the read itself.
  try {
    await runDueRecurring(req.user._id);
  } catch (err) {
    logger.error({ err }, 'Recurring generation on transactions load failed');
  }

  const filter = { userId: req.user._id };
  if (type === 'income' || type === 'expense') {
    filter.type = type;
  }
  if (typeof category === 'string' && category.trim()) {
    // Case-insensitive exact match, preserving the old client-side behavior.
    filter.category = { $regex: `^${escapeRegExp(category.trim())}$`, $options: 'i' };
  }
  if (typeof search === 'string' && search.trim()) {
    filter.description = { $regex: escapeRegExp(search.trim()), $options: 'i' };
  }

  // Backward compatibility: without page/limit params the endpoint returns
  // the plain array exactly as before (the Dashboard aggregates need it all).
  if (pageRaw === undefined && limitRaw === undefined) {
    const transactions = await Transaction.find(filter).sort({ date: -1 });
    return res.json(transactions);
  }

  const { page, limit } = parsePagination(pageRaw, limitRaw);

  const total = await Transaction.countDocuments(filter);
  const transactions = await Transaction.find(filter)
    .sort({ date: -1 })
    .skip((page - 1) * limit)
    .limit(limit);
  res.json({ transactions, total, page, limit });
}));

// Quote a CSV field when it contains a comma, quote, or line break,
// doubling any embedded quotes (RFC 4180).
const escapeCsvField = (value) => {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// GET /api/transactions/export — full CSV dump of the user's transactions
// (no pagination; it is an export), oldest first.
router.get('/transactions/export', authMiddleware, asyncHandler(async (req, res) => {
  const transactions = await Transaction.find({ userId: req.user._id }).sort({ date: 1 });

  const lines = ['date,description,category,type,amount'];
  for (const t of transactions) {
    const date = t.date ? new Date(t.date).toISOString().slice(0, 10) : '';
    lines.push([
      date,
      escapeCsvField(t.description),
      escapeCsvField(t.category),
      t.type,
      t.amount
    ].join(','));
  }

  const filename = `transactions-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  // BOM so Excel opens UTF-8 correctly.
  res.send('\uFEFF' + lines.join('\n'));
}));

// POST /api/transactions/import (auth + CSRF) — body { csv: string } in the
// export format. Valid rows not already present (same day/description/
// category/type/amount) are inserted; bad rows are reported, not fatal.
router.post('/transactions/import', authMiddleware, asyncHandler(async (req, res) => {
  if (typeof req.body?.csv !== 'string') {
    return res.status(400).json({ error: 'csv must be a string.' });
  }
  const { rows, errors } = parseTransactionsCsv(req.body.csv);
  if (!rows.length) {
    return res.status(400).json({ error: errors[0]?.error || 'No valid rows found.', errors: errors.slice(0, 20) });
  }
  const result = await importRows(req.user._id, rows);
  res.status(201).json({ ...result, invalid: errors.length, errors: errors.slice(0, 20) });
}));

// POST /api/transactions/import-rows (auth + CSRF) — body { rows: [{ date,
// description, category, type, amount }] }: rows the user reviewed in the
// scan-a-statement flow. Same validation and dedupe as the CSV import.
router.post('/transactions/import-rows', authMiddleware, asyncHandler(async (req, res) => {
  const input = req.body?.rows;
  if (!Array.isArray(input) || !input.length) {
    return res.status(400).json({ error: 'rows must be a non-empty array.' });
  }
  if (input.length > MAX_IMPORT_ROWS) {
    return res.status(400).json({ error: `Too many rows (max ${MAX_IMPORT_ROWS}).` });
  }
  const rows = [], errors = [];
  input.forEach((raw, i) => {
    const r = validateRow(raw);
    if (r.error) errors.push({ line: i + 1, error: r.error }); else rows.push(r.row);
  });
  if (!rows.length) {
    return res.status(400).json({ error: errors[0].error, errors: errors.slice(0, 20) });
  }
  const result = await importRows(req.user._id, rows);
  res.status(201).json({ ...result, invalid: errors.length, errors: errors.slice(0, 20) });
}));

// GET /api/reports/monthly (auth) — PDF summary of ?month (YYYY-MM, default
// current): totals, spending by category, largest expenses, budget status.
router.get('/reports/monthly', authMiddleware, asyncHandler(async (req, res) => {
  const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : monthKey(new Date());
  const [y, mo] = m.split('-').map(Number);
  const start = new Date(y, mo - 1, 1);
  const end = new Date(y, mo, 1);
  const txs = await Transaction.find({
    userId: req.user._id,
    date: { $gte: start, $lt: end }
  }).select('type category amount description date').sort({ date: 1 });
  const budgets = await Budget.find({ userId: req.user._id });
  const monthLabel = start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const pdf = await buildMonthlyReport({ monthLabel, transactions: txs, budgets });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="money-report-${m}.pdf"`);
  res.setHeader('Content-Length', pdf.length);
  res.send(pdf);
}));

// GET /api/summary (auth) — income/expense totals and per-category spend for
// ?month (YYYY-MM, default current), computed in the database so clients
// don't need to download every transaction to draw a month.
router.get('/summary', authMiddleware, asyncHandler(async (req, res) => {
  const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : monthKey(new Date());
  const [y, mo] = m.split('-').map(Number);
  const rows = await Transaction.aggregate([
    { $match: { userId: req.user._id, date: { $gte: new Date(y, mo - 1, 1), $lt: new Date(y, mo, 1) } } },
    { $group: { _id: { type: '$type', category: '$category' }, total: { $sum: '$amount' }, count: { $sum: 1 } } }
  ]);
  // Totals are integer cents (exact) until the final conversion.
  let income = 0, expense = 0;
  const byCategory = [];
  for (const r of rows) {
    if (r._id.type === 'income') income += r.total;
    else {
      expense += r.total;
      byCategory.push({ category: r._id.category, total: r.total, count: r.count });
    }
  }
  byCategory.sort((a, b) => b.total - a.total);
  res.json({
    month: m,
    income: fromCents(income),
    expense: fromCents(expense),
    net: fromCents(income - expense),
    byCategory: byCategory.map((c) => ({ ...c, total: fromCents(c.total) }))
  });
}));

// Checks whether a newly saved expense pushed its category's total spend
// across the user's warning/danger budget thresholds (their settings, or
// the 80/100 defaults), and notifies the user's subscribed devices if so.
// Resolves silently when there is no budget for the category or no
// threshold was crossed.
async function checkBudgetThreshold(savedTx) {
  const catMatch = { $regex: `^${escapeRegExp(savedTx.category)}$`, $options: 'i' };
  const budget = await Budget.findOne({
    userId: savedTx.userId,
    category: catMatch
  });
  if (!budget || !(budget.limit > 0)) return;

  // Per-user thresholds; fall back to 80/100 when the user never set them.
  const user = await User.findById(savedTx.userId).select('settings').lean();
  const warningPct = user?.settings?.budgetWarningPct ?? 80;
  const dangerPct = user?.settings?.budgetDangerPct ?? 100;

  // Budgets are monthly: only count spend in the saved transaction's month.
  const d = new Date(savedTx.date);
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1);
  const monthEnd = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const agg = await Transaction.aggregate([
    { $match: {
      userId: savedTx.userId, type: 'expense', category: catMatch,
      date: { $gte: monthStart, $lt: monthEnd }
    } },
    { $group: { _id: null, total: { $sum: '$amount' } } }
  ]);
  // Cents throughout: the aggregate is stored cents, the documents expose decimals.
  const totalCents = agg.length ? agg[0].total : 0;
  const limitCents = toCents(budget.limit);
  const pctBefore = ((totalCents - toCents(savedTx.amount)) / limitCents) * 100;
  const pctNow = (totalCents / limitCents) * 100;
  const total = fromCents(totalCents);

  const crossedWarning = pctBefore < warningPct && pctNow >= warningPct;
  const crossedDanger = pctBefore < dangerPct && pctNow >= dangerPct;
  if (!crossedWarning && !crossedDanger) return;

  const over = crossedDanger;
  await sendPushToUser(savedTx.userId, {
    title: over
      ? `Budget alert: ${savedTx.category} over limit`
      : `Budget alert: ${savedTx.category} at ${Math.round(pctNow)}%`,
    body: over
      ? `You've spent ${total.toFixed(2)} of your ${budget.limit.toFixed(2)} budget.`
      : `You've used ${Math.round(pctNow)}% of your ${budget.limit.toFixed(2)} budget.`,
    url: '/'
  });
}

router.post('/transactions', authMiddleware, asyncHandler(async (req, res) => {
  const { description, amount, type, category, date } = req.body;
  
  if (typeof description !== 'string' || typeof category !== 'string' || typeof type !== 'string') {
    return res.status(400).json({ error: 'Invalid input fields format' });
  }

  const transaction = new Transaction({
    userId: req.user._id,
    description,
    amount,
    type,
    category,
    date
  });
  const saved = await transaction.save();

  // Fire-and-forget budget alert: if this expense newly pushes the
  // category's total spend across 80% or 100% of its budget limit,
  // notify the user's subscribed devices. Never blocks the response.
  if (saved.type === 'expense') {
    checkBudgetThreshold(saved).catch(err =>
      logger.error({ err }, 'Budget push check failed')
    );
  }

  res.status(201).json(saved);
}));

router.put('/transactions/:id', authMiddleware, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { description, amount, type, category, date } = req.body;
  
  if (typeof description !== 'string' || typeof category !== 'string' || typeof type !== 'string') {
    return res.status(400).json({ error: 'Invalid input fields format' });
  }

  const updated = await Transaction.findOneAndUpdate(
    { _id: id, userId: req.user._id },
    { description, amount, type, category, date },
    { new: true, runValidators: true }
  );
  
  if (!updated) {
    return res.status(404).json({ error: 'Transaction not found' });
  }
  res.json(updated);
}));

router.delete('/transactions/:id', authMiddleware, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const deleted = await Transaction.findOneAndDelete({ _id: id, userId: req.user._id });
  if (!deleted) {
    return res.status(404).json({ error: 'Transaction not found' });
  }
  res.json({ message: 'Transaction deleted successfully' });
}));

// --- RECEIPT ATTACHMENTS (SCOPED TO AUTH USER) ---
// Receipts are photos stored as buffers on the Transaction document
// (Render's disk is ephemeral). Uploads go through dedicated multipart
// endpoints so the JSON create/update routes stay untouched.

const receiptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RECEIPT_BYTES },
  fileFilter: (req, file, cb) => {
    // Accept anything image/* here; the strict allowlist (no SVG, etc.)
    // is enforced by validateReceiptUpload after parsing.
    if (file.mimetype && file.mimetype.toLowerCase().startsWith('image/')) {
      return cb(null, true);
    }
    cb(new Error('Only image files are accepted as receipts.'));
  }
}).single('receipt');

// Wraps the multer middleware so MulterErrors (e.g. file too large)
// become clean JSON responses instead of hitting the generic handler.
const parseReceiptUpload = (req, res, next) => {
  receiptUpload(req, res, (err) => {
    if (err) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).json({ error: err.message || 'Receipt upload failed.' });
    }
    next();
  });
};

router.post('/transactions/:id/receipt', authMiddleware, parseReceiptUpload, asyncHandler(async (req, res) => {
  const check = validateReceiptUpload(req.file);
  if (!check.ok) {
    return res.status(check.status).json({ error: check.error });
  }
  const tx = await Transaction.findOne({ _id: req.params.id, userId: req.user._id });
  if (!tx) {
    return res.status(404).json({ error: 'Transaction not found' });
  }
  tx.receipt = { data: req.file.buffer, contentType: req.file.mimetype.toLowerCase() };
  await tx.save();
  res.status(201).json({ message: 'Receipt attached.', hasReceipt: true });
}));

router.get('/transactions/:id/receipt', authMiddleware, asyncHandler(async (req, res) => {
  const tx = await Transaction.findOne({ _id: req.params.id, userId: req.user._id })
    .select('+receipt.data');
  if (!tx || !tx.receipt || !tx.receipt.data) {
    return res.status(404).json({ error: 'Receipt not found' });
  }
  res.set('Content-Type', tx.receipt.contentType || 'image/jpeg');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Length', tx.receipt.data.length);
  res.send(tx.receipt.data);
}));

router.delete('/transactions/:id/receipt', authMiddleware, asyncHandler(async (req, res) => {
  const tx = await Transaction.findOne({ _id: req.params.id, userId: req.user._id });
  if (!tx) {
    return res.status(404).json({ error: 'Transaction not found' });
  }
  tx.receipt = undefined;
  await tx.save();
  res.json({ message: 'Receipt removed.', hasReceipt: false });
}));

// --- RECURRING TRANSACTIONS (SCOPED TO AUTH USER) ---
// Entries are templates; actual Transaction documents are materialized lazily
// by runDueRecurring() on login and on transaction data loads.

router.get('/recurring', authMiddleware, asyncHandler(async (req, res) => {
  const items = await RecurringTransaction.find({ userId: req.user._id }).sort({ nextRunDate: 1 });
  res.json(items);
}));

router.post('/recurring', authMiddleware, asyncHandler(async (req, res) => {
  const { type, description, amount, category, frequency, nextRunDate, active } = req.body;

  if (typeof description !== 'string' || typeof category !== 'string' ||
      typeof type !== 'string' || typeof frequency !== 'string') {
    return res.status(400).json({ error: 'Invalid input fields format' });
  }
  if (!isValidFrequency(frequency)) {
    return res.status(400).json({ error: 'Frequency must be weekly, biweekly, monthly or yearly' });
  }
  const start = nextRunDate ? new Date(nextRunDate) : new Date();
  if (isNaN(start.getTime())) {
    return res.status(400).json({ error: 'Invalid next run date' });
  }

  const item = new RecurringTransaction({
    userId: req.user._id,
    type,
    description,
    amount,
    category,
    frequency,
    nextRunDate: start,
    active: active !== false
  });
  const saved = await item.save();
  res.status(201).json(saved);
}));

router.patch('/recurring/:id', authMiddleware, asyncHandler(async (req, res) => {
  const allowed = ['type', 'description', 'amount', 'category', 'frequency', 'nextRunDate', 'active'];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }
  if (updates.frequency !== undefined && !isValidFrequency(updates.frequency)) {
    return res.status(400).json({ error: 'Frequency must be weekly, biweekly, monthly or yearly' });
  }
  if (updates.nextRunDate !== undefined) {
    const d = new Date(updates.nextRunDate);
    if (isNaN(d.getTime())) {
      return res.status(400).json({ error: 'Invalid next run date' });
    }
    updates.nextRunDate = d;
  }

  const updated = await RecurringTransaction.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    updates,
    { new: true, runValidators: true }
  );
  if (!updated) {
    return res.status(404).json({ error: 'Recurring transaction not found' });
  }
  res.json(updated);
}));

router.delete('/recurring/:id', authMiddleware, asyncHandler(async (req, res) => {
  const deleted = await RecurringTransaction.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!deleted) {
    return res.status(404).json({ error: 'Recurring transaction not found' });
  }
  res.json({ message: 'Recurring transaction deleted successfully' });
}));

// GET /api/forecast (auth) — project recurring income/expenses per month for
// the next N months (default 3, max 12). Read-only: never materializes.
router.get('/forecast', authMiddleware, asyncHandler(async (req, res) => {
  const months = Math.max(1, Math.min(12, parseInt(req.query.months, 10) || 3));
  const recurring = await RecurringTransaction.find({ userId: req.user._id, active: true });
  res.json(projectForecast(recurring, months));
}));

// --- BUDGETS (SCOPED TO AUTH USER) ---

router.get('/budgets', authMiddleware, asyncHandler(async (req, res) => {
  const budgets = await Budget.find({ userId: req.user._id });
  res.json(budgets);
}));

router.post('/budgets', authMiddleware, asyncHandler(async (req, res) => {
  const { category, limit } = req.body;
  if (!category || typeof category !== 'string' || !category.trim()) {
    return res.status(400).json({ error: 'Category is required and must be a string' });
  }
  
  // Upsert budget limit for a category scoped to the specific user
  const budget = await Budget.findOneAndUpdate(
    { category: category.trim(), userId: req.user._id },
    { limit },
    { new: true, upsert: true, runValidators: true }
  );
  res.json(budget);
}));

router.delete('/budgets/:id', authMiddleware, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const deleted = await Budget.findOneAndDelete({ _id: id, userId: req.user._id });
  if (!deleted) {
    return res.status(404).json({ error: 'Budget not found' });
  }
  res.json({ message: 'Budget deleted successfully' });
}));

// PATCH /api/budgets/:id (auth + CSRF) — toggle the rollover flag (unspent
// budget carries into next month). Accepts { rollover: boolean }.
router.patch('/budgets/:id', authMiddleware, asyncHandler(async (req, res) => {
  const { rollover } = req.body || {};
  if (rollover !== true && rollover !== false) {
    return res.status(400).json({ error: 'rollover must be true or false' });
  }
  const budget = await Budget.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id },
    { rollover },
    { new: true, runValidators: true }
  );
  if (!budget) {
    return res.status(404).json({ error: 'Budget not found' });
  }
  res.json(budget);
}));

// GET /api/budgets/rollover (auth) — unspent amounts carried into ?month
// (YYYY-MM, default current month) for rollover-enabled budgets.
// Returns { [category]: amount }.
router.get('/budgets/rollover', authMiddleware, asyncHandler(async (req, res) => {
  const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : monthKey(new Date());
  const budgets = await Budget.find({ userId: req.user._id, rollover: true });
  if (budgets.length === 0) return res.json({});
  // Previous month's transactions only — the query is bounded and indexed.
  const [y, mo] = m.split('-').map(Number);
  const prevStart = new Date(y, mo - 2, 1);
  const prevEnd = new Date(y, mo - 1, 1);
  const txs = await Transaction.find({
    userId: req.user._id,
    type: 'expense',
    date: { $gte: prevStart, $lt: prevEnd }
  }).select('category amount date type');
  res.json(computeRollover(budgets, txs, m));
}));

// --- GOALS (SCOPED TO AUTH USER) ---

router.get('/goals', authMiddleware, asyncHandler(async (req, res) => {
  const goals = await Goal.find({ userId: req.user._id });
  res.json(goals);
}));

router.post('/goals', authMiddleware, asyncHandler(async (req, res) => {
  const { name, target, current, deadline } = req.body;
  
  if (typeof name !== 'string') {
    return res.status(400).json({ error: 'Invalid name format' });
  }

  const goal = new Goal({
    userId: req.user._id,
    name,
    target,
    current,
    deadline
  });
  const saved = await goal.save();
  res.status(201).json(saved);
}));

router.put('/goals/:id', authMiddleware, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { name, target, current, deadline } = req.body;
  
  if (typeof name !== 'string') {
    return res.status(400).json({ error: 'Invalid name format' });
  }

  const updated = await Goal.findOneAndUpdate(
    { _id: id, userId: req.user._id },
    { name, target, current, deadline },
    { new: true, runValidators: true }
  );
  
  if (!updated) {
    return res.status(404).json({ error: 'Goal not found' });
  }
  res.json(updated);
}));

router.delete('/goals/:id', authMiddleware, asyncHandler(async (req, res) => {
  const { id } = req.params;
  const deleted = await Goal.findOneAndDelete({ _id: id, userId: req.user._id });
  if (!deleted) {
    return res.status(404).json({ error: 'Goal not found' });
  }
  res.json({ message: 'Goal deleted successfully' });
}));

// --- PUSH NOTIFICATIONS ---

// Public: the client needs the VAPID public key before it can subscribe.
// 503 when push isn't configured so the UI can hide the opt-in.
router.get('/push/vapid-public-key', (req, res) => {
  if (!process.env.VAPID_PUBLIC_KEY) {
    return res.status(503).json({ error: 'Push notifications are not configured.' });
  }
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

// Save (or refresh) a device's push subscription. Upserted by endpoint so
// re-subscribing from the same device never creates duplicates.
router.post('/push/subscribe', authMiddleware, asyncHandler(async (req, res) => {
  const { endpoint, keys } = req.body || {};
  if (
    typeof endpoint !== 'string' || !endpoint ||
    !keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string'
  ) {
    return res.status(400).json({ error: 'Invalid push subscription.' });
  }
  await PushSubscription.findOneAndUpdate(
    { endpoint },
    { userId: req.user._id, endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
    { upsert: true, new: true }
  );
  res.status(201).json({ message: 'Push subscription saved.' });
}));

// Remove a device's push subscription (e.g. when the user opts out).
router.delete('/push/unsubscribe', authMiddleware, asyncHandler(async (req, res) => {
  const { endpoint } = req.body || {};
  if (typeof endpoint !== 'string' || !endpoint) {
    return res.status(400).json({ error: 'Invalid endpoint.' });
  }
  await PushSubscription.deleteOne({ endpoint, userId: req.user._id });
  res.json({ message: 'Push subscription removed.' });
}));

// --- USER PROFILE & SETTINGS ---

// GET /api/user/profile (auth) — public profile fields. Email is read-only:
// it's the login identity and can never be changed through the API.
router.get('/user/profile', authMiddleware, asyncHandler(async (req, res) => {
  res.json({
    name: req.user.name,
    email: req.user.email,
    createdAt: req.user.createdAt
  });
}));

// PATCH /api/user/profile (auth + CSRF) — updates the display name only.
router.patch('/user/profile', authMiddleware, asyncHandler(async (req, res) => {
  const { name } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ error: 'Name must be between 1 and 100 characters.' });
  }
  const updated = await User.findOneAndUpdate(
    { _id: req.user._id },
    { $set: { name: name.trim() } },
    { new: true, runValidators: true }
  );
  res.json({ name: updated.name, email: updated.email });
}));

// POST /api/user/change-password (auth + CSRF) — verifies the current
// password, rehashes with the current PBKDF2 params, and closes every other
// session so a changed password actually locks out other devices.
router.post('/user/change-password', authMiddleware, asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Invalid input format' });
  }
  if (newPassword.length < 12) {
    return res.status(400).json({ error: 'New password must be at least 12 characters long' });
  }

  // Need the full document (authMiddleware strips the password fields).
  const user = await User.findById(req.user._id);
  if (!user) {
    return res.status(401).json({ error: 'User does not exist.' });
  }
  const iterations = user.hashIterations || LEGACY_PBKDF2_ITERATIONS;
  const computedHash = await hashPassword(currentPassword, user.passwordSalt, iterations);
  if (!safeHashEquals(computedHash, user.passwordHash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  user.passwordSalt = generateSalt();
  user.passwordHash = await hashPassword(newPassword, user.passwordSalt);
  user.hashIterations = PBKDF2_ITERATIONS;
  await user.save();

  // Keep only the current session; every other device is signed out.
  const cookies = parseCookies(req.headers.cookie);
  const currentToken = cookies['sessionToken'];
  const keepHashed = currentToken ? [hashToken(currentToken)] : [];
  const result = await Session.deleteMany({
    userId: user._id,
    token: { $nin: keepHashed }
  });
  res.json({ message: 'Password changed successfully.', otherSessionsClosed: result.deletedCount });
}));

// GET /api/user/settings (auth) — budget alert thresholds, 80/100 when unset.
router.get('/user/settings', authMiddleware, asyncHandler(async (req, res) => {
  const s = req.user.settings || {};
  res.json({
    budgetWarningPct: s.budgetWarningPct ?? 80,
    budgetDangerPct: s.budgetDangerPct ?? 100,
    billReminders: s.billReminders ?? true
  });
}));

// PATCH /api/user/settings (auth + CSRF) — accepts thresholds and the bill
// reminder toggle; missing fields keep their current values. Warning must
// stay below danger.
router.patch('/user/settings', authMiddleware, asyncHandler(async (req, res) => {
  const { budgetWarningPct, budgetDangerPct, billReminders } = req.body || {};
  const cur = req.user.settings || {};
  const w = budgetWarningPct === undefined ? (cur.budgetWarningPct ?? 80) : Number(budgetWarningPct);
  const d = budgetDangerPct === undefined ? (cur.budgetDangerPct ?? 100) : Number(budgetDangerPct);
  if (!Number.isFinite(w) || !Number.isFinite(d) || w < 1 || w > 100 || d < 1 || d > 100) {
    return res.status(400).json({ error: 'Thresholds must be numbers between 1 and 100.' });
  }
  if (!(w < d)) {
    return res.status(400).json({ error: 'Warning threshold must be less than the danger threshold.' });
  }
  const set = { 'settings.budgetWarningPct': w, 'settings.budgetDangerPct': d };
  let bill = cur.billReminders ?? true;
  if (billReminders !== undefined) {
    bill = billReminders === true || billReminders === 'true';
    set['settings.billReminders'] = bill;
  }
  await User.updateOne(
    { _id: req.user._id },
    { $set: set },
    { runValidators: true }
  );
  res.json({ budgetWarningPct: w, budgetDangerPct: d, billReminders: bill });
}));

// POST /api/user/logout-all (auth + CSRF) — closes every session except the
// current one, identified by hashing the presented cookie like logout does.
router.post('/user/logout-all', authMiddleware, asyncHandler(async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const currentToken = cookies['sessionToken'];
  const keepHashed = currentToken ? [hashToken(currentToken)] : [];
  const result = await Session.deleteMany({
    userId: req.user._id,
    token: { $nin: keepHashed }
  });
  res.json({ message: 'Signed out of all other devices.', sessionsClosed: result.deletedCount });
}));

module.exports = router;
