const mongoose = require('mongoose');

// Maintenance Schema
const MaintenanceSchema = new mongoose.Schema({
  dealer: { type: String },
  leasingCompany: { type: String },
  nextInspection: { type: Date, default: null },
  maintenanceRequired: { type: Date, default: null },
});

const maskFuelCardNumber = (raw) => {
  if (raw === undefined || raw === null) return '';
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length < 4) return '****';
  return `**** **** **** ${digits.slice(-4)}`;
};

// Fuel Card Schema (Sensitive PIN & CVC removed for PCI-DSS & compliance; at most last 4 digits kept)
const FuelCardSchema = new mongoose.Schema({
  supplier: { type: String },
  cardNumber: { type: String, set: maskFuelCardNumber },
});

// Vehicle Schema
const VehicleSchema = new mongoose.Schema({
  requiredLicense: { type: [String]},
  vehicleType: { type: String},
  name: { type: String},
  pricePerKilometer: { type: Number, min: [0, 'Price per kilometer cannot be negative'] },
  pricePerHour: { type: Number },
  licensePlate: { type: String, trim: true, uppercase: true },
  licensePlateNormalized: { type: String, trim: true, uppercase: true },
  model: { type: String},
  fuelType: { type: String},
  transmissionType: { type: String},
  purchasingDate: { type: Date },
  isTowBar: { type: Boolean, default: false },
  floors :{type:Number},
  length: { type: Number },
  width: { type: Number},
  height: { type: Number},
  contents: { type: mongoose.Schema.Types.Mixed },
  tailLiftLength: { type: Number},
  drawWeight: { type: Number },
  maintenance: { type: MaintenanceSchema },
  fuelCard: { type: FuelCardSchema},
}, { timestamps: true });

VehicleSchema.index(
  { licensePlateNormalized: 1 },
  {
    unique: true,
    partialFilterExpression: { licensePlateNormalized: { $type: 'string', $gt: '' } },
  }
);

const VehicleModel = mongoose.model('Vehicle', VehicleSchema);
VehicleModel.maskFuelCardNumber = maskFuelCardNumber;
module.exports = VehicleModel;
