const mongoose = require('mongoose');
const { validatePhoneNumber } = require('../utils/phoneValidator');

const customerSchema = new mongoose.Schema({
  type: {
    type: String,
    required: true,
    default: 'Customer',
    enum: ['leads', 'Customer'], // Ensure valid types
  },
  typeOfCustomer: {
    type: String,
    required: true,
    default: 'individual',
  },
  salutation: { type: String },
  firstName: { type: String },
  lastName: { type: String },
  gender: { type: String },
  email: {
    type: String,
    required: true,
    unique: true,
  },
  contact: {
    type: String,
    validate: {
      validator: validatePhoneNumber,
      message: 'Please enter a valid telephone number (e.g. 010 1234567 or +31 10 1234567).'
    }
  },
  taal: { type: String },
  findUs: { type: String },
  mobile: {
    type: String,
    validate: {
      validator: validatePhoneNumber,
      message: 'Please enter a valid mobile number (e.g. 06 12345678 or +31 6 12345678).'
    }
  },
  customerIndex: {
    type: Number,
    index: true,
  },
  companyName: { type: String, trim: true },
  kvkNumber: { type: String, trim: true, default: '' },
  vatNumber: { type: String, trim: true, default: '' },
  contacts: [{
    salutation: { type: String },
    firstName: { type: String },
    lastName: { type: String },
    email: { type: String },
    mobile: {
      type: String,
      validate: {
        validator: validatePhoneNumber,
        message: 'Please enter a valid contact mobile number.'
      }
    },
    contact: {
      type: String,
      validate: {
        validator: validatePhoneNumber,
        message: 'Please enter a valid contact telephone number.'
      }
    },
    role: { type: String, default: 'General' },
  }],
  status: {
    type: String,
    default: 'Active',
    enum: ['Active', 'Inactive', 'Suspended'],
  },
  gdprAnonymised: { type: Boolean, default: false },
  anonymisedAt: { type: Date, default: null },
  anonymisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  address: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Address',
  }]
}, { timestamps: true });


// { type: this.type }
customerSchema.pre('save', async function () {
  if (!this.isNew) return;
  if (
    this.customerIndex !== undefined &&
    this.customerIndex !== null &&
    Number.isFinite(Number(this.customerIndex)) &&
    Number(this.customerIndex) > 0
  ) {
    return;
  }
  const { getNextCustomerIndex } = require('../utils/sequenceGenerator');
  this.customerIndex = await getNextCustomerIndex();
});

const { applySoftDeleteSchema } = require('../utils/softDeleteUtil');
applySoftDeleteSchema(customerSchema);

module.exports = mongoose.model('Customer', customerSchema);
