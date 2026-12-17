const Counter = require('../models/counterModel');
const mongoose = require('mongoose');

/**
 * Determines whether the current environment is Staging/Testing or Live Statutory Production.
 * Enforces Dutch Belastingdienst compliance: All test documents must bear TEST- prefix.
 *
 * Rules:
 * 1. If IS_PRODUCTION is 'true' or IS_STAGING is 'false' -> false (Official Live Production).
 * 2. If running on Vercel (*.vercel.app), localhost, or NODE_ENV !== 'production' -> true (Staging / Test).
 * 3. If IS_STAGING is 'true' -> true.
 */
function isStagingEnvironment() {
  if (
    process.env.IS_PRODUCTION === 'true' ||
    process.env.IS_STAGING === 'false' ||
    process.env.VERCEL_ENV === 'production'
  ) {
    return false;
  }
  return (
    process.env.NODE_ENV !== 'production' ||
    process.env.IS_STAGING === 'true' ||
    Boolean(process.env.VERCEL)
  );
}

/**
 * Thread-safe atomic invoice sequence allocator for Belastingdienst compliance.
 * Guarantee: Strictly sequential, gap-free, zero-collision invoice numbers.
 */
async function getNextInvoiceIndex(Type = 'invoice', isStaging = isStagingEnvironment(), year = new Date().getFullYear()) {
  const normalizedType = String(Type || 'invoice').trim().toLowerCase();
  const prefix = isStaging ? 'TEST-INV-' : '';
  const seqKey = `invoice_${prefix}${year}_${normalizedType}`;

  // Check if counter already exists
  let counter = await Counter.findById(seqKey);

  if (!counter) {
    // Dynamically initialize from current maximum index in database (strictly matching production vs staging prefix)
    const Invoice = mongoose.model('Invoice');
    const seriesRegex = isStaging
      ? new RegExp(`^TEST-INV-${year}/(\\d+)$`)
      : new RegExp(`^${year}/(\\d+)$`);
    const existingInvoices = await Invoice.find({
      Type: new RegExp(`^${normalizedType}$`, 'i'),
      index: seriesRegex
    }, 'index').lean();

    let maxNum = 0;
    existingInvoices.forEach(inv => {
      if (inv.index) {
        const m = String(inv.index).match(/(\d+)$/);
        if (m) {
          const num = parseInt(m[1], 10);
          if (num > maxNum) maxNum = num;
        }
      }
    });

    try {
      counter = await Counter.findOneAndUpdate(
        { _id: seqKey },
        { $setOnInsert: { seq: maxNum } },
        { upsert: true, returnDocument: 'after' }
      );
    } catch (e) {
      counter = await Counter.findById(seqKey);
    }
  }

  // Atomically increment using MongoDB findOneAndUpdate with $inc
  const updatedCounter = await Counter.findOneAndUpdate(
    { _id: seqKey },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );

  return `${prefix}${year}/${String(updatedCounter.seq).padStart(4, '0')}`;
}

/**
 * Shared atomic ledger document sequence allocator (Credit Notes & Payment Reversals).
 */
async function getNextLedgerDocumentIndex(docType, prefixBase, fieldName, isStaging = isStagingEnvironment(), year = new Date().getFullYear()) {
  const prefix = isStaging ? `TEST-${prefixBase}-` : `${prefixBase}-`;
  const seqKey = `${docType}_${prefix}${year}`;

  let counter = await Counter.findById(seqKey);

  if (!counter) {
    const Payment = mongoose.model('Payment');
    const seriesRegex = isStaging
      ? new RegExp(`^TEST-${prefixBase}-${year}/(\\d+)$`)
      : new RegExp(`^${prefixBase}-${year}/(\\d+)$`);
    const existingDocs = await Payment.find({
      type: docType,
      [fieldName]: seriesRegex
    }, fieldName).lean();

    let maxNum = 0;
    existingDocs.forEach(doc => {
      if (doc[fieldName]) {
        const m = String(doc[fieldName]).match(/(\d+)$/);
        if (m) {
          const num = parseInt(m[1], 10);
          if (num > maxNum) maxNum = num;
        }
      }
    });

    try {
      counter = await Counter.findOneAndUpdate(
        { _id: seqKey },
        { $setOnInsert: { seq: maxNum } },
        { upsert: true, returnDocument: 'after' }
      );
    } catch (e) {
      counter = await Counter.findById(seqKey);
    }
  }

  const updatedCounter = await Counter.findOneAndUpdate(
    { _id: seqKey },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );

  return `${prefix}${year}/${String(updatedCounter.seq).padStart(4, '0')}`;
}

/**
 * Thread-safe atomic credit note sequence allocator.
 * Produces format: CN-2026/0001 (or TEST-CN-2026/0001 in staging).
 */
async function getNextCreditNoteIndex(isStaging = isStagingEnvironment(), year = new Date().getFullYear()) {
  return getNextLedgerDocumentIndex('credit_note', 'CN', 'creditNoteIndex', isStaging, year);
}

/**
 * Thread-safe atomic payment reversal sequence allocator.
 * Produces format: REV-2026/0001 (or TEST-REV-2026/0001 in staging).
 */
async function getNextReversalIndex(isStaging = isStagingEnvironment(), year = new Date().getFullYear()) {
  return getNextLedgerDocumentIndex('reversal', 'REV', 'reversalIndex', isStaging, year);
}

/**
 * Thread-safe atomic quote sequence allocator.
 * Produces format: 2026/0001 (or TEST-QUO-2026/0001 in staging).
 * Guarantees zero duplicate key (E11000) collisions even under high concurrency or pre-existing records.
 */
async function getNextQuoteIndex(isStaging = isStagingEnvironment(), year = new Date().getFullYear()) {
  const prefix = isStaging ? 'TEST-QUO-' : '';
  const seqKey = `quote_${prefix}${year}`;

  let counter = await Counter.findById(seqKey);

  if (!counter) {
    const Finance = mongoose.model('Finance');
    const regex = new RegExp(`^${prefix}${year}/(\\d+)`);
    const existingQuotes = await Finance.find({
      index: regex
    }, 'index').lean();

    let maxNum = 0;
    existingQuotes.forEach(q => {
      if (q.index) {
        const m = String(q.index).match(/\/(\d+)(?:-v\d+)?$/);
        if (m) {
          const num = parseInt(m[1], 10);
          if (num > maxNum) maxNum = num;
        }
      }
    });

    try {
      counter = await Counter.findOneAndUpdate(
        { _id: seqKey },
        { $setOnInsert: { seq: maxNum } },
        { upsert: true, returnDocument: 'after' }
      );
    } catch (e) {
      counter = await Counter.findById(seqKey);
    }
  }

  // Atomically increment counter, and ensure candidateIndex is not already occupied in MongoDB
  const Finance = mongoose.model('Finance');
  while (true) {
    const updatedCounter = await Counter.findOneAndUpdate(
      { _id: seqKey },
      { $inc: { seq: 1 } },
      { returnDocument: 'after', upsert: true }
    );

    const candidateIndex = `${prefix}${year}/${String(updatedCounter.seq).padStart(4, '0')}`;
    const exists = await Finance.findOne({ index: candidateIndex }, '_id').lean();
    if (!exists) {
      return candidateIndex;
    }
    // If collision exists in the database already (e.g. legacy data), the loop continues to the next number
  }
}

/**
 * Thread-safe atomic job sequence allocator.
 * Produces format: 2026/0001 (or TEST-JOB-2026/0001 in staging).
 * Guarantees zero duplicate index collisions even under high concurrency or pre-existing records.
 */
async function getNextJobIndex(isStaging = false, year = new Date().getFullYear()) {
  const prefix = isStaging ? 'TEST-JOB-' : '';
  const seqKey = `job_${prefix}${year}`;

  let counter = await Counter.findById(seqKey);

  if (!counter) {
    const JobSchedule = mongoose.model('jobSchedule');
    const regex = new RegExp(`^${prefix}${year}/(\\d+)`);
    const existingJobs = await JobSchedule.find({
      index: regex
    }, 'index').lean();

    let maxNum = 0;
    existingJobs.forEach(j => {
      if (j.index) {
        const m = String(j.index).match(/(\d+)$/);
        if (m) {
          const num = parseInt(m[1], 10);
          if (num > maxNum) maxNum = num;
        }
      }
    });

    try {
      counter = await Counter.findOneAndUpdate(
        { _id: seqKey },
        { $setOnInsert: { seq: maxNum } },
        { upsert: true, returnDocument: 'after' }
      );
    } catch (e) {
      counter = await Counter.findById(seqKey);
    }
  }

  // Atomically increment counter, and ensure candidateIndex is not already occupied in MongoDB
  const JobSchedule = mongoose.model('jobSchedule');
  while (true) {
    const updatedCounter = await Counter.findOneAndUpdate(
      { _id: seqKey },
      { $inc: { seq: 1 } },
      { returnDocument: 'after', upsert: true }
    );

    const candidateIndex = `${prefix}${year}/${String(updatedCounter.seq).padStart(4, '0')}`;
    const exists = await JobSchedule.findOne({ index: candidateIndex }, '_id').lean();
    if (!exists) {
      return candidateIndex;
    }
    // If collision exists in the database already (e.g. legacy data), the loop continues to the next number
  }
}

/**
 * Thread-safe atomic customer index allocator.
 * Guarantee: Zero duplicate customerIndex collisions under concurrency; deleted customer numbers are never reused.
 */
async function getNextCustomerIndex() {
  const Customer = mongoose.models.Customer || require('../models/customer');
  const seqKey = 'customer_index_seq';

  let counter = await Counter.findById(seqKey);
  if (!counter) {
    const lastCustomer = await Customer.findOne({}, 'customerIndex').sort({ customerIndex: -1 }).lean();
    const maxSeq = lastCustomer && Number.isFinite(Number(lastCustomer.customerIndex)) ? Number(lastCustomer.customerIndex) : 0;
    try {
      counter = await Counter.findOneAndUpdate(
        { _id: seqKey },
        { $setOnInsert: { seq: maxSeq } },
        { upsert: true, returnDocument: 'after' }
      );
    } catch (e) {
      counter = await Counter.findById(seqKey);
    }
  }

  while (true) {
    const updatedCounter = await Counter.findOneAndUpdate(
      { _id: seqKey },
      { $inc: { seq: 1 } },
      { returnDocument: 'after', upsert: true }
    );
    const candidate = Number(updatedCounter.seq);
    const exists = await Customer.findOne({ customerIndex: candidate }, '_id').lean();
    if (!exists) {
      return candidate;
    }
  }
}

/**
 * Thread-safe monotonic Lead index allocator.
 * Guarantee: Deleted lead numbers are never reused.
 */
async function getNextLeadIndex() {
  const Lead = mongoose.models.Lead || require('../models/lead');
  const seqKey = 'lead_index_seq';

  let counter = await Counter.findById(seqKey);
  if (!counter) {
    const lastLead = await Lead.findOne({}, 'leadIndex').sort({ leadIndex: -1 }).lean();
    const maxSeq = lastLead && Number.isFinite(Number(lastLead.leadIndex)) ? Number(lastLead.leadIndex) : 0;
    counter = await Counter.findOneAndUpdate(
      { _id: seqKey },
      { $setOnInsert: { seq: maxSeq } },
      { upsert: true, returnDocument: 'after' }
    );
  }

  while (true) {
    const updatedCounter = await Counter.findOneAndUpdate(
      { _id: seqKey },
      { $inc: { seq: 1 } },
      { returnDocument: 'after', upsert: true }
    );
    const candidate = Number(updatedCounter.seq);
    const exists = await Lead.findOne({ leadIndex: candidate }, '_id').lean();
    if (!exists) {
      return candidate;
    }
  }
}

/**
 * Thread-safe monotonic DamageClaim number allocator (CLM-YYYY-XXXX).
 * Guarantee: Deleted claim numbers are never reused.
 */
async function getNextClaimNumber(year = new Date().getFullYear()) {
  const DamageClaim = mongoose.models.DamageClaim || require('../models/damageClaimModel');
  const prefix = `CLM-${year}-`;
  const seqKey = `claim_seq_${year}`;

  let counter = await Counter.findById(seqKey);
  if (!counter) {
    const existingClaims = await DamageClaim.find(
      { claimNumber: new RegExp(`^CLM-${year}-(\\d+)$`) },
      'claimNumber'
    ).lean();
    let maxSeq = 0;
    for (const c of existingClaims) {
      const m = String(c.claimNumber || '').match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxSeq) maxSeq = n;
      }
    }
    counter = await Counter.findOneAndUpdate(
      { _id: seqKey },
      { $setOnInsert: { seq: maxSeq } },
      { upsert: true, returnDocument: 'after' }
    );
  }

  while (true) {
    const updatedCounter = await Counter.findOneAndUpdate(
      { _id: seqKey },
      { $inc: { seq: 1 } },
      { returnDocument: 'after', upsert: true }
    );
    const candidate = `${prefix}${String(updatedCounter.seq).padStart(4, '0')}`;
    const exists = await DamageClaim.findOne({ claimNumber: candidate }, '_id').lean();
    if (!exists) {
      return candidate;
    }
  }
}

module.exports = {
  isStagingEnvironment,
  getNextInvoiceIndex,
  getNextCreditNoteIndex,
  getNextReversalIndex,
  getNextQuoteIndex,
  getNextJobIndex,
  getNextCustomerIndex,
  getNextLeadIndex,
  getNextClaimNumber,
};
