const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: { type: String },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, default: 'Staff' },
  gender: { type: String },
  language: { type: String },
  dob: { type: Date },
  telephone: { type: String },
  postCode: { type: String },
  houseNumber: { type: String },
  addition: { type: String },
  street: { type: String },
  city: { type: String },
  country: { type: String },
  inservice: { type: Date },
  outofservice: { type: Date },
  trailPeriod: { type: Number },
  contract: {
    startDate: { type: Date },
    endDate: { type: Date },
    type: { type: String },
    hourlyWage: { type: Number },
    hoursWeek: { type: Number },
    daysWeek: { type: String },
  },
  drivingLicense: { type: [String] },
  skills: { type: [String] },
  access: {
  type: [String],
  default: ['Dashboard']
},
  documentNumber: { type: String },
  isActive: { type: Boolean, default: true },
  isRestricted: { type: Boolean, default: false },
  lastActiveAt: { type: Date, default: null },
  twoFactorEnabled: { type: Boolean, default: false },
  twoFactorSecret: { type: String, select: false },
  twoFactorPendingSecret: { type: String, select: false },
  inviteTokenHash: { type: String, select: false },
  inviteExpiresAt: { type: Date, select: false },
  passwordPending: { type: Boolean, default: false },

}, { timestamps: true });

const User = mongoose.models.User || mongoose.model('User', userSchema);
if (!mongoose.models.user) {
  try {
    mongoose.model('user', userSchema);
  } catch (e) {}
}

module.exports = User;
