const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const emailTemplateSchema = new Schema({
    quote: { type: String, default: "" },
    quoteReminders: { type: String, default: "" },
    quoteAcceptance: { type: String, default: "" },
    appointment: { type: String, default: "" },
    rescheduleAppointment: { type: String, default: "" },
    invoice: { type: String, default: "" },
    invoiceReminder: { type: String, default: "" },
    paymentReceived: { type: String, default: "" },
    confirmation: { type: String, default: "" },
    cancellation: { type: String, default: "" },
    paymentReminder: { type: String, default: "" },
    paymentReminder2: { type: String, default: "" },
    employeeWelcome: { type: String, default: "" },
    taskAssignment: { type: String, default: "" },
    thankyou: { type: String, default: "" },
    storageInovice: { type: String, default: "" },
});

const standardPriceSchema = {
    pricePerMeterCubic: { type: Number, default: 0 },
    pricePerHour: { type: Number, default: 0 },
    pricePerKilometer: { type: Number, default: 0 },
    cubicMeterPerHourPerEmployee: { type: Number, default: 0 },
    packingBoxPerHour: { type: Number, default: 10 },
    unPackagingBoxPerHour: { type: Number, default: 10 },
    assemblingTimePerfurniture: { type: Number, default: 15 },
    disassemblingTimePerfurniture: { type: Number, default: 15 },
    propertySurcharges: { type: Schema.Types.Mixed, default: {} },
};

const appSettingsSchema = new Schema({
    language: { type: String, default: 'US English' },
    country: { type: String, default: 'NL Netherlands' },
    adminNotificationEmail: { type: String, default: '' },
    timezone: { type: String, default: 'UTC +01:00 (Europe/Amsterdam)' },
    timezoneName: { type: String, default: 'Europe/Amsterdam' },
    currency: { type: String, default: 'EUR' },
    currencySymbol: { type: String, default: '€' },
    currencyPosition: { type: String, default: 'before' },
    currencyDecimals: { type: Number, default: 2 },
    defaultVatBasis: { type: String, enum: ['inclusive', 'exclusive'], default: 'exclusive' },
    emailTemplates: emailTemplateSchema,
    standardPrice: standardPriceSchema
}, { timestamps: true });

const AppSettings = mongoose.model('AppSettings', appSettingsSchema);

module.exports = AppSettings;
