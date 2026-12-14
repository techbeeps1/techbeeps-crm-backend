


const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username : { type: String},
  email: { type: String, required: true, unique: true},
  password: { type: String, required: true },
  role: { type: String, enum: ['customer', 'admin'], default: 'customer' },  // Add the role field with a default value
  isActive: { type: Boolean, default: true },
  isRestricted: { type: Boolean, default: false },
  lastActiveAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
