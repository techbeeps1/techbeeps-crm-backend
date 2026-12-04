const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const dynamicSchema = new mongoose.Schema({
  dynamicFields: {
    type: Map,
    of: mongoose.Schema.Types.Mixed
  },
}, { strict: false });

const invoiceSchema = new mongoose.Schema({
  index: { type: String },
  Type: { type: String, default: "invoice" },
  customer: {
    type: Schema.Types.ObjectId,
    ref: 'Customer',
  },
  contactPerson: {
    type: Schema.Types.ObjectId,
    ref: 'User',
  },
  package: {
    type: Schema.Types.ObjectId,
    ref: 'package',
  },
  financialTemplate: {
    type: Schema.Types.ObjectId,
    ref: 'DocumentTemplate',
  },
  job: {
    type: Schema.Types.ObjectId,
    ref: 'jobSchedule',
  },
  invoiceMoment: {
    type: String,
    trim: true,
  },
  invoiceSharePercent: {
    type: Number,
    default: null,
  },
  invoiceFixedAmount: {
    type: Number,
    default: null,
  },
  storageUnit: {
    type: Schema.Types.ObjectId,
    ref: 'Storage',
    default: null,
  },
  storagePeriodKey: {
    type: String,
    default: null,
  },
  btw: { type: String },
  jobinput: { type: dynamicSchema, default: {} },
  reference: { type: String },
  discount: { type: Number, default: 0 },
  discountedPrice: { type: Number, default: 0 },
  discount_description: { type: String },
  year: { type: Number, default: () => new Date().getFullYear() },
  Status: { type: String },
  note: { type: String },
  ignoreRules: { type: String },
  items: [{
    salesgroup: {
      type: Schema.Types.ObjectId,
      ref: 'SalesGroup',
    },
    componentId: { type: String },
    isManual: { type: Boolean, default: false },
    manualOverride: { type: Boolean, default: false },
    manualReason: { type: String },
    description: { type: String },
    quantity: { type: Number },
    price: { type: Number },
    btw: { type: String }
  }],
  paid: { type: Number, default: 0 },
  credited: { type: Number, default: 0 },
  balanceDue: { type: Number },
  dueDate: { type: Date },
  payment: { type: String, default: "Unpaid" },
  vat: { type: String },
  subTotal: { type: Number },
  total: { type: Number },
  date: { type: Date },
  expire_date: { type: Date },
  taxTypeSalesGroup: {
    type: Schema.Types.ObjectId,
    ref: 'taxTypeSalesGroup',
  },
  remark: {type: String},
  capabilityToken: {
    type: String,
    unique: true,
    sparse: true,
    index: true,
  },
  tokenExpiresAt: {
    type: Date,
  },
  isStaging: {
    type: Boolean,
    default: () => {
      const { isStagingEnvironment } = require('../utils/sequenceGenerator');
      return isStagingEnvironment();
    },
  },
  idempotencyKey: {
    type: String,
    sparse: true,
    index: true,
  },
  companySnapshot: {
    type: Object,
    default: null,
  },
  customerSnapshot: {
    type: Object,
    default: null,
  },
  statutorySnapshot: {
    type: Object,
    default: null,
  },
}, { timestamps: true });

invoiceSchema.index({ index: 1 }, { unique: true, sparse: true });
invoiceSchema.index(
  { storageUnit: 1, storagePeriodKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      storageUnit: { $type: 'objectId' },
      storagePeriodKey: { $type: 'string' },
    },
  }
);



invoiceSchema.pre('save', async function () {
  // Task 41: Guarantee dueDate and expire_date synchronization on document save
  if (this.dueDate && !this.expire_date) {
    this.expire_date = this.dueDate;
  } else if (this.expire_date && !this.dueDate) {
    this.dueDate = this.expire_date;
  } else if (!this.dueDate && !this.expire_date) {
    const base = this.date || this.createdAt || new Date();
    const defaultDue = new Date(new Date(base).getTime() + 14 * 86400000);
    this.dueDate = defaultDue;
    this.expire_date = defaultDue;
  }

  if (!this.isNew) return;

  const crypto = require('crypto');
  if (!this.capabilityToken) {
    this.capabilityToken = crypto.randomBytes(32).toString('hex');
  }
  if (!this.tokenExpiresAt) {
    const expiry = new Date();
    expiry.setDate(expiry.getDate() + 30);
    this.tokenExpiresAt = expiry;
  }

  // B9: Never consume a sequential invoice number while in Draft status
  const normalizedStatus = String(this.Status || 'Draft').trim().toLowerCase();
  if (normalizedStatus === 'draft') {
    if (!this.index || String(this.index).trim() === '') {
      this.index = undefined;
    }
    return;
  }

  const { isStagingEnvironment, getNextInvoiceIndex } = require('../utils/sequenceGenerator');
  const isStaging = isStagingEnvironment();
  const prefix = isStaging ? 'TEST-INV-' : '';
  const currentYear = new Date().getFullYear();

  // If index is already explicitly provided
  if (this.index && typeof this.index === 'string' && this.index.trim() !== '') {
    if (isStaging && !this.index.startsWith('TEST-')) {
      this.index = `${prefix}${this.index}`;
    } else if (!isStaging && this.index.startsWith('TEST-')) {
      this.index = this.index.replace(/^TEST-(?:INV-)?/i, '');
    }
    return;
  }

  const Type = this.Type || 'invoice';
  this.index = await getNextInvoiceIndex(Type, isStaging, currentYear);
});



module.exports = mongoose.model("Invoice", invoiceSchema);