const mongoose = require('mongoose');
const { moneyField, moneyJson } = require('../lib/money');

const goalSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  name: {
    type: String,
    required: [true, 'Goal name is required'],
    trim: true,
    maxlength: [100, 'Goal name cannot exceed 100 characters']
  },
  // Both stored as integer cents (see lib/money.js).
  target: moneyField({ required: 'Target amount is required', label: 'Target' }),
  current: { ...moneyField({ minCents: 0, label: 'Current savings' }), default: 0 },
  deadline: {
    type: Date
  }
}, {
  timestamps: true,
  toJSON: moneyJson,
  toObject: moneyJson
});

// Goals are always listed per user.
goalSchema.index({ userId: 1 });

module.exports = mongoose.model('Goal', goalSchema);
