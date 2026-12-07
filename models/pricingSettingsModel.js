const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const pricingSettingsSchema = new Schema({
  version: {
    type: Number,
    required: true,
    unique: true,
    index: true,
  },
  name: {
    type: String,
    required: true,
    default: function () {
      return `Pricing Settings v${this.version || 3}`;
    },
  },
  description: {
    type: String,
    default: '',
  },
  startDate: {
    type: Date,
    required: true,
    default: Date.now,
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true,
  },
  settings: {
    type: Schema.Types.Mixed,
    required: true,
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
  },
  updatedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
  },
  auditLog: {
    type: [
      {
        field: { type: String, required: true },
        oldValue: { type: Schema.Types.Mixed },
        newValue: { type: Schema.Types.Mixed },
        changedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        changedByName: { type: String, default: 'Admin' },
        changedAt: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },
}, {
  timestamps: true,
});

// Ensure only one version can be active at a time if isActive is true
pricingSettingsSchema.pre('save', async function () {
  if (this.isActive) {
    await this.constructor.updateMany(
      { _id: { $ne: this._id } },
      { $set: { isActive: false } }
    );
  }
});

module.exports = mongoose.model('PricingSettings', pricingSettingsSchema);
