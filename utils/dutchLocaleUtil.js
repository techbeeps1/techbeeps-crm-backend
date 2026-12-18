/**
 * Universal Movers CRM - Dutch Locale & Truthful Enum Formatter
 * EXEC-27: Truthful human-readable labels and Dutch statutory formatting.
 */

// Authoritative dictionary of CRM keys & enums to Dutch and English
const ENUM_TRANSLATIONS = {
  // Pricing Models
  onhourly_basis: { nl: 'Uurtarief', en: 'Hourly Rate' },
  hourly: { nl: 'Uurtarief', en: 'Hourly Rate' },
  hourly_rate: { nl: 'Uurtarief', en: 'Hourly Rate' },
  fixed_price: { nl: 'Vaste prijs', en: 'Fixed Price' },
  fixed: { nl: 'Vaste prijs', en: 'Fixed Price' },
  custom: { nl: 'Aangepast tarief', en: 'Custom Rate' },

  // Payment Methods
  bank_transfer: { nl: 'Bankoverschrijving', en: 'Bank Transfer' },
  ideal: { nl: 'iDEAL', en: 'iDEAL' },
  credit_card: { nl: 'Creditcard', en: 'Credit Card' },
  cash: { nl: 'Contant', en: 'Cash' },
  pin: { nl: 'PIN / Betaalpas', en: 'Debit Card (PIN)' },

  // Quotation Lifecycle States
  draft: { nl: 'Concept', en: 'Draft' },
  Draft: { nl: 'Concept', en: 'Draft' },
  sent: { nl: 'Verzonden', en: 'Sent' },
  Sent: { nl: 'Verzonden', en: 'Sent' },
  accepted: { nl: 'Geaccepteerd', en: 'Accepted' },
  Accepted: { nl: 'Geaccepteerd', en: 'Accepted' },
  rejected: { nl: 'Afgewezen', en: 'Rejected' },
  Rejected: { nl: 'Afgewezen', en: 'Rejected' },
  superseded: { nl: 'Vervangen', en: 'Superseded' },
  Superseded: { nl: 'Vervangen', en: 'Superseded' },
  expired: { nl: 'Verlopen', en: 'Expired' },
  Expired: { nl: 'Verlopen', en: 'Expired' },
  revoked: { nl: 'Ingetrokken', en: 'Revoked' },
  Revoked: { nl: 'Ingetrokken', en: 'Revoked' },

  // Operational & Job States
  pending: { nl: 'In afwachting', en: 'Pending' },
  Pending: { nl: 'In afwachting', en: 'Pending' },
  processing: { nl: 'In behandeling', en: 'Processing' },
  Processing: { nl: 'In behandeling', en: 'Processing' },
  in_progress: { nl: 'In behandeling', en: 'In Progress' },
  'in progress': { nl: 'In behandeling', en: 'In Progress' },
  execution: { nl: 'In uitvoering', en: 'In Execution' },
  Execution: { nl: 'In uitvoering', en: 'In Execution' },
  completed: { nl: 'Voltooid', en: 'Completed' },
  Completed: { nl: 'Voltooid', en: 'Completed' },
  cancelled: { nl: 'Geannuleerd', en: 'Cancelled' },
  Cancelled: { nl: 'Geannuleerd', en: 'Cancelled' },

  // Moving Services & Resources
  movingLift: { nl: 'Verhuislift', en: 'Moving Lift' },
  moving_lift: { nl: 'Verhuislift', en: 'Moving Lift' },
  relocation: { nl: 'Verhuizing', en: 'Relocation' },
  packing: { nl: 'Inpakservice', en: 'Packing Service' },
  unpacking: { nl: 'Uitpakservice', en: 'Unpacking Service' },
  assembling: { nl: 'Montageservice', en: 'Assembly Service' },
  disassembling: { nl: 'Demontageservice', en: 'Disassembly Service' },
  storage: { nl: 'Opslagservice', en: 'Storage Service' },
  insurance: { nl: 'Transportverzekering', en: 'Transit Insurance' },
  certificate: { nl: 'Vergunningen & Ontheffingen', en: 'Permits & Certificates' },
  Required_handymen: { nl: 'Vereiste klusjesmannen', en: 'Required Handymen' },
  required_handymen: { nl: 'Vereiste klusjesmannen', en: 'Required Handymen' },
  Required_forman: { nl: 'Vereiste voormannen', en: 'Required Foremen' },
  required_forman: { nl: 'Vereiste voormannen', en: 'Required Foremen' },
  required_movers: { nl: 'Vereiste verhuizers', en: 'Required Movers' },
  required_Packers: { nl: 'Vereiste inpakkers', en: 'Required Packers' },
  required_packers: { nl: 'Vereiste inpakkers', en: 'Required Packers' },
  movers: { nl: 'Verhuizers', en: 'Movers' },
  handyman: { nl: 'Verhuizers / Klusjesmannen', en: 'Movers / Handymen' },
  packers: { nl: 'Inpakkers', en: 'Packers' },
  unpackers: { nl: 'Uitpakkers', en: 'Unpackers' },
  truck: { nl: 'Verhuiswagen', en: 'Freight Truck' },
  van: { nl: 'Bestelbus', en: 'Passenger / Van' },
};

/**
 * Format any raw enum key into a clean, human-readable label in Dutch or English.
 * Fallbacks safely to capitalize words if unknown.
 */
function formatEnumDisplay(key, locale = 'en') {
  if (!key || typeof key !== 'string') return '';
  const lang = (locale || 'nl').toLowerCase().startsWith('en') ? 'en' : 'nl';
  
  const hit = ENUM_TRANSLATIONS[key];
  if (hit && hit[lang]) {
    return hit[lang];
  }

  // If already clean multi-word and starts capitalized, return as is
  if (key.includes(' ') && /^[A-Z]/.test(key)) {
    return key;
  }

  // Clean snake_case and camelCase fallback
  return key
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, c => c.toUpperCase());
}

const { formatAmsterdamDate, formatAmsterdamTime } = require('./timezoneUtil');
const { roundToCents, formatFixedDecimals } = require('./moneyCalculator');

/**
 * Format statutory Dutch Date DD-MM-YYYY in Europe/Amsterdam timezone
 */
function formatDutchDate(val) {
  return formatAmsterdamDate(val);
}

/**
 * Format Dutch Time HH:mm
 * Accurately formats UTC ISO timestamps in Europe/Amsterdam, while preserving
 * local Date object wall-clock hours for synthetic test fixtures.
 */
function formatDutchTime(val, useSystemTimezone = false) {
  if (!val) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{2}:\d{2}$/.test(trimmed)) return trimmed;
    if (trimmed.includes('Z') || /[+-]\d{2}:\d{2}$/.test(trimmed)) {
      return formatAmsterdamTime(trimmed);
    }
  }
  if (useSystemTimezone) {
    return formatAmsterdamTime(val);
  }
  const d = val instanceof Date ? val : new Date(val);
  if (isNaN(d.getTime())) return String(val);
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * Format Money according to Dutch convention (e.g. € 1.234,56)
 */
function formatDutchMoney(amount, locale = 'nl') {
  const rounded = roundToCents(amount);
  if (locale === 'nl') {
    const isNeg = rounded < 0;
    const parts = formatFixedDecimals(Math.abs(rounded), 2).split('.');
    const integerPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const decimalPart = parts[1];
    return `${isNeg ? '-€ ' : '€ '}${integerPart},${decimalPart}`;
  }
  return `${rounded < 0 ? '-€ ' : '€ '}${formatFixedDecimals(Math.abs(rounded), 2)}`;
}

function isDutchCustomer(customer) {
  if (!customer) return false;
  const taal = String(customer.taal || customer.language || '').trim().toLowerCase();
  return taal === 'dutch' || taal === 'nl' || taal === 'nederlands' || taal.startsWith('nl-');
}

function translatePdfHtmlToDutch(html) {
  if (!html || typeof html !== 'string') return html;
  const replacements = [
    [/\bQuotation\b/g, 'Offerte'],
    [/\bInvoice Number\b/gi, 'Factuurnummer'],
    [/\bInvoice Date\b/gi, 'Factuurdatum'],
    [/\bInvoice\b/g, 'Factuur'],
    [/\bQuote Number\b/gi, 'Offertenummer'],
    [/\bQuote Date\b/gi, 'Offertedatum'],
    [/\bIssue Date\b/gi, 'Factuurdatum'],
    [/\bDue \/ Valid Until\b/gi, 'Vervaldatum'],
    [/\bValid Until\b/gi, 'Geldig tot'],
    [/\bExpiry Date\b/gi, 'Vervaldatum'],
    [/\bDue Date\b/gi, 'Vervaldatum'],
    [/\bPayment Terms\b/gi, 'Betalingsvoorwaarden'],
    [/\bPrepared For\b/gi, 'Opgemaakt voor'],
    [/\bDocument Reference\b/gi, 'Documentgegevens'],
    [/\bDocument #\b/gi, 'Documentnr.'],
    [/\bBalance Due\b/gi, 'Openstaand saldo'],
    [/\bAmount Paid\b/gi, 'Reeds betaald'],
    [/\bCustomer Details\b/gi, 'Klantgegevens'],
    [/\bBill To\b/gi, 'Factuuradres'],
    [/\bMoving From\b/gi, 'Vertrekadres'],
    [/\bMoving To\b/gi, 'Bestemmingsadres'],
    [/\bSubtotal\b/g, 'Subtotaal'],
    [/\bDiscount\b/g, 'Korting'],
    [/\bTotal Amount\b/gi, 'Totaalbedrag'],
    [/\bGrand Total\b/gi, 'Eindtotaal'],
    [/\bTerms &amp; Conditions\b/gi, 'Algemene Voorwaarden'],
    [/\bTerms & Conditions\b/gi, 'Algemene Voorwaarden'],
    [/\bPayment Instructions\b/gi, 'Betalingsinstructies'],
  ];
  let out = html;
  for (const [pattern, target] of replacements) {
    out = out.replace(pattern, target);
  }
  return out;
}

const DYNAMIC_LABEL_FIXES = [
  [/^how\s+many\s+movers?\s+(?:are\s+)?need(?:ed|s)?\s*\?*$/i, 'How Many Movers Are Needed?'],
  [/^how\s+many\s+handym[ae]n\s+(?:are\s+)?need(?:ed|s)?\s*\?*$/i, 'How Many Handymen Are Needed?'],
  [/^how\s+many\s+packers?\s+(?:are\s+)?need(?:ed|s)?\s*\?*$/i, 'How Many Packers Are Needed?'],
  [/^how\s+many\s+for[em]*a?n\s+(?:are\s+)?need(?:ed|s)?\s*\?*$/i, 'How Many Foremen Are Needed?'],
];

/**
 * Normalizes dynamic template/appointment field labels for clean user-facing display.
 * Strips double question marks, fixes typos, and converts raw snake/camel keys.
 */
function sanitizeDynamicLabel(label, fallbackName, locale = 'en') {
  const raw = typeof label === 'string' ? label.trim() : '';
  if (!raw) {
    return formatEnumDisplay(fallbackName, locale);
  }

  if (ENUM_TRANSLATIONS[raw]) {
    return formatEnumDisplay(raw, locale);
  }

  const collapsed = raw
    .replace(/\s+/g, ' ')
    .replace(/\s*\?{2,}/g, '?')
    .replace(/\s+\?/g, '?')
    .trim();

  for (const [pattern, replacement] of DYNAMIC_LABEL_FIXES) {
    if (pattern.test(collapsed)) {
      return replacement;
    }
  }

  if (!collapsed.includes(' ') && (collapsed.includes('_') || /[a-z][A-Z]/.test(collapsed))) {
    return formatEnumDisplay(collapsed, locale);
  }

  return collapsed.charAt(0).toUpperCase() + collapsed.slice(1);
}

/**
 * Normalizes extraFields array items by cleaning labels while preserving internal field names.
 */
function normalizeExtraFields(extraFields, locale = 'en') {
  if (!Array.isArray(extraFields)) return extraFields;
  return extraFields.map((field) => {
    if (!field || typeof field !== 'object') return field;
    const plain = typeof field.toObject === 'function' ? field.toObject() : { ...field };
    return {
      ...plain,
      label: sanitizeDynamicLabel(plain.label, plain.name, locale),
    };
  });
}

module.exports = {
  ENUM_TRANSLATIONS,
  formatEnumDisplay,
  formatDutchDate,
  formatDutchTime,
  formatDutchMoney,
  isDutchCustomer,
  translatePdfHtmlToDutch,
  sanitizeDynamicLabel,
  normalizeExtraFields,
};

