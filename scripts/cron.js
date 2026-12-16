// Scheduled job (Render cron): materialize due recurring transactions and
// send bill reminders for every user, so neither depends on a login.
// Safe to run repeatedly: recurring claims are atomic, reminders are
// stamped once per bill per day.
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const { runDueRecurring } = require('../lib/recurring');
const { sendDueBillReminders } = require('../lib/billReminders');
const logger = require('../lib/logger');
const { migrateMoneyToCents } = require('../lib/migrations/moneyCents');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/budget-manager');
  // The cron job can start before the web service has migrated; never write cents into decimal data.
  await migrateMoneyToCents();
  let created = 0, reminders = 0, users = 0;
  for await (const user of User.find({}).select('settings')) {
    users += 1;
    try { created += await runDueRecurring(user._id); } catch (err) { logger.error({ err }, 'cron: recurring failed'); }
    reminders += await sendDueBillReminders(user);
  }
  logger.info({ users, created, reminders }, 'cron: done');
  await mongoose.disconnect();
})().catch((err) => { logger.fatal({ err }, 'cron: failed'); process.exit(1); });
