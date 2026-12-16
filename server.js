require('dotenv').config();
const mongoose = require('mongoose');
const app = require('./app');
const logger = require('./lib/logger');
const { migrateMoneyToCents } = require('./lib/migrations/moneyCents');

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/budget-manager';

// Last-resort process handlers: log and fail loudly instead of dying silently.
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception — shutting down');
  process.exit(1);
});

// Connect, migrate, then listen: the port stays closed (so the host's health
// check keeps failing) until stored data matches what this code expects.
let server;
const start = async () => {
  try {
    await mongoose.connect(MONGODB_URI);
    logger.info('Successfully connected to MongoDB.');
  } catch (err) {
    logger.fatal({ err }, 'CRITICAL: MongoDB connection error. Make sure your database is running.');
    process.exit(1); // Exit process on db connection failure
  }
  try {
    await migrateMoneyToCents();
  } catch (err) {
    logger.fatal({ err }, 'CRITICAL: money migration failed; refusing to serve.');
    process.exit(1);
  }
  runMigrations();
  // Bind strictly to loopback in dev/testing, 0.0.0.0 in prod.
  const host = process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
  server = app.listen(PORT, host, () => {
    logger.info(`Budget Manager server running on http://${host}:${PORT}`);
  });
};
start();

// Self-contained migration script to assign orphaned records to a seeded user.
//
// SECURITY: The seed user is DISABLED by default. It only runs when explicitly
// enabled via SEED_DEFAULT_USER=true, and credentials must come from the
// SEED_USER_EMAIL / SEED_USER_PASSWORD environment variables — never hardcoded
// (a previous version created a user with a publicly visible password).
async function runMigrations() {
  try {
    const User = require('./models/User');
    const Transaction = require('./models/Transaction');
    const Budget = require('./models/Budget');
    const Goal = require('./models/Goal');
    const crypto = require('crypto');

    // Constant-time hex comparison so hash checks don't leak via timing.
    const safeHashEquals = (a, b) => {
      const bufA = Buffer.from(String(a), 'utf8');
      const bufB = Buffer.from(String(b), 'utf8');
      return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
    };

    let user = null;

    // 1. Optional one-time seed user (opt-in only)
    if (process.env.SEED_DEFAULT_USER === 'true') {
      const seedEmail = (process.env.SEED_USER_EMAIL || '').toLowerCase().trim();
      const seedPassword = process.env.SEED_USER_PASSWORD || '';

      if (!seedEmail || seedPassword.length < 12) {
        logger.warn('Migration: SEED_DEFAULT_USER=true but SEED_USER_EMAIL / SEED_USER_PASSWORD (min 12 chars) are not set. Skipping seed.');
      } else {
        user = await User.findOne({ email: seedEmail });
        if (!user) {
          logger.info('Migration: Creating seed user...');
          const salt = crypto.randomBytes(16).toString('hex');
          const hash = crypto.pbkdf2Sync(seedPassword, salt, 310000, 64, 'sha512').toString('hex');
          user = new User({
            name: 'Seeded User',
            email: seedEmail,
            passwordHash: hash,
            passwordSalt: salt,
            hashIterations: 310000
          });
          await user.save();
          logger.info('Migration: Seed user created successfully.');
        } else {
          // User already exists (e.g. created by an older version): refresh the
          // password from env when it differs, so .env stays the source of truth.
          const iterations = user.hashIterations || 1000;
          const currentHash = crypto.pbkdf2Sync(seedPassword, user.passwordSalt, iterations, 64, 'sha512').toString('hex');
          if (!safeHashEquals(currentHash, user.passwordHash)) {
            logger.info('Migration: Seed user exists — updating password from env...');
            const salt = crypto.randomBytes(16).toString('hex');
            user.passwordSalt = salt;
            user.passwordHash = crypto.pbkdf2Sync(seedPassword, salt, 310000, 64, 'sha512').toString('hex');
            user.hashIterations = 310000;
            await user.save();
            logger.info('Migration: Seed user password updated.');
          } else {
            logger.info('Migration: Seed user already up to date.');
          }
        }
      }
    }

    // 2. Assign orphaned records to the seeded user (only when one exists)
    if (!user) {
      logger.info('Migration: No seed user configured; skipping orphan-record assignment.');
      return;
    }

    const resultTx = await Transaction.updateMany({ userId: { $exists: false } }, { $set: { userId: user._id } });
    const resultBudget = await Budget.updateMany({ userId: { $exists: false } }, { $set: { userId: user._id } });
    const resultGoal = await Goal.updateMany({ userId: { $exists: false } }, { $set: { userId: user._id } });

    if (resultTx.modifiedCount > 0 || resultBudget.modifiedCount > 0 || resultGoal.modifiedCount > 0) {
      logger.info(`Migration complete: Assigned ${resultTx.modifiedCount} transactions, ${resultBudget.modifiedCount} budgets, and ${resultGoal.modifiedCount} goals to seed user.`);
    } else {
      logger.info('Migration: No orphaned records to assign.');
    }
  } catch (err) {
    logger.error({ err }, 'Migration failed');
  }
}

// Finish in-flight requests and close the DB on deploy/restart (Render sends SIGTERM).
const shutdown = (signal) => {
  logger.info({ signal }, 'Shutting down');
  const finish = async () => {
    await mongoose.connection.close().catch(() => {});
    process.exit(0);
  };
  if (server) server.close(finish); else finish(); // not listening yet (still migrating)
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
