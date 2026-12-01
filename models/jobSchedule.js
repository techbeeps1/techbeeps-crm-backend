const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema({
  postcode: { type: String },
  houseNumber: { type: String },
  addition: { type: String, default: '' },
  street: { type: String },
  city: { type: String },
  floor: { type: String, default: '' },
  hasElevator: { type: Boolean, default: false },
  deliveringBoxes: { type: Boolean, default: false },
  placingSigns: { type: Boolean, default: false },
  applyForPermit: { type: Boolean, default: false },
  country: { type: String },
  typeOfProperty: { type: String },
  distanceToLift: { type: String },
  distanceToApartment: { type: String },
  _id: false
});

const relocationSchema = new mongoose.Schema({
  relocation_totalVolume: { type: Number, default: 0 },
  relocation_pricePerMeterCubic: { type: Number, default: 0 },
  relocation_requiredHours: { type: Number, default: 0 },
  relocation_movers: { type: Number, default: 0 },
  relocation_travelTime: { type: Number, default: 0 },
  relocation_pricePerHour: { type: Number, default: 0 },
  relocation_distance: { type: Number, default: 0 },
  relocation_pricePerKilometer: { type: Number, default: 0 },
  relocation_totalBoxes: { type: Number, default: 0 },
  movingLift_quantity: { type: Number, default: 0 },
  movingLift_price: { type: Number, default: 0 },
  packing_requiredHours: { type: Number, default: 0 },
  packing_appliedPrice: { type: Number, default: 0 },
  packing_requiredPackers: { type: Number, default: 0 },
  unpacking_requiredHours: { type: Number, default: 0 },
  unpacking_appliedPrice: { type: Number, default: 0 },
  unpacking_requiredPackers: { type: Number, default: 0 },
  assembling_requiredHours: { type: Number, default: 0 },
  assembling_appliedPrice: { type: Number, default: 0 },
  assembling_requiredHandyman: { type: Number, default: 0 },
  certificate_quantity: { type: Number, default: 0 },
  certificate_price: { type: Number, default: 0 },
  disassembling_requiredHours: { type: Number, default: 0 },
  disassembling_appliedPrice: { type: Number, default: 0 },
  disassembling_requiredHandyman: { type: Number, default: 0 },
  storage_storageVolume: { type: Number, default: 0 },
  storage_appliedPrice: { type: Number, default: 0 },
  storage_additionCharges: { type: Number, default: 0 },
  insurance_quantity: { type: Number, default: 0 },
  insurance_price: { type: Number, default: 0 },
  total_handyman: { type: Number, default: 0 },
  _id: false
});

const jodScheduleSchema = new mongoose.Schema({
  status: { type: String, default: "PENDING" },
  index: { type: String },
  date: { type: Date, default: Date.now },
  load: { type: addressSchema },
  unload: { type: addressSchema },
  services: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ServiceType' }],
  knownAddress: { type: Boolean, default: false },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: [true, 'Customer is required'] },
  package: { type: mongoose.Schema.Types.ObjectId, ref: 'package' },
  offer: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Finance' }],
  invoice: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' }],
  materials: [
    {
      material: { type: mongoose.Schema.Types.ObjectId, ref: 'MovingBox' },
      quantity: { type: Number, required: true, min: 1 },
      _id: false
    }
  ],
  relocation: { type: relocationSchema },

  // EXEC-32: Canonical State Machine Audit History
  statusHistory: [
    {
      fromStatus: { type: String },
      toStatus: { type: String },
      changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      changedByName: { type: String },
      userRole: { type: String },
      changedAt: { type: Date, default: Date.now },
      reason: { type: String },
    }
  ],

  // EXEC-32: Worker & Foreman Field Execution Journey
  executionDetails: {
    startedAt: { type: Date },
    completedAt: { type: Date },
    startKilometres: { type: Number, default: 0 },
    endKilometres: { type: Number, default: 0 },
    totalKilometres: { type: Number, default: 0 },
    foremanId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    foremanName: { type: String },
    operationalNotes: { type: String, default: '' },
    actualMovers: { type: Number, default: 0 },
    billableHours: { type: Number, default: 0 },
    payrollHours: { type: Number, default: 0 },
    materialsUsed: [
      {
        materialName: { type: String },
        quantity: { type: Number, default: 0 },
        unitPrice: { type: Number, default: 0 },
        totalPrice: { type: Number, default: 0 },
      }
    ],
    damageReports: [
      {
        room: { type: String },
        item: { type: String },
        description: { type: String },
        severity: { type: String, enum: ['Minor', 'Moderate', 'Severe'], default: 'Minor' },
        reportedAt: { type: Date, default: Date.now },
        reportedBy: { type: String },
        photos: [{ type: String }],
      }
    ],
    customerSignature: {
      signerName: { type: String },
      signatureData: { type: String }, // Base64 data URL
      signedAt: { type: Date },
      signerRole: { type: String, default: 'Customer' },
    },
    colliCount: { type: Number, default: 0 },
    colliNotes: { type: String, default: '' },
  },
  calculationBasis: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  idempotencyKey: {
    type: String,
    index: true,
    sparse: true,
  },
}, { timestamps: true });

jodScheduleSchema.pre('save', async function () {
  if (!this.isNew) return;

  if (this.index && typeof this.index === 'string' && this.index.trim() !== '') {
    return;
  }

  // UM3-027 / Task 31: Atomic thread-safe job sequence allocator (concurrency collision proof)
  const { getNextJobIndex } = require('../utils/sequenceGenerator');
  const currentYear = new Date().getFullYear();
  this.index = await getNextJobIndex(false, currentYear);
});

module.exports = mongoose.model("jobSchedule", jodScheduleSchema);
