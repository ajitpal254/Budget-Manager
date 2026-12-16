const mongoose = require('mongoose');
const { moneyField, moneyJson } = require('../lib/money');

const budgetSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  category: {
    type: String,
    required: [true, 'Category is required'],
    trim: true,
    maxlength: [50, 'Category cannot exceed 50 characters']
  },
  // Stored as integer cents (see lib/money.js).
  limit: moneyField({ required: 'Budget limit is required', label: 'Limit' }),
  rollover: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true,
  toJSON: moneyJson,
  toObject: moneyJson
});

// Enforce unique categories per user
budgetSchema.index({ category: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('Budget', budgetSchema);
