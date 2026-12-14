const Storage = require('../models/Resources/storageModel');
const Invoice = require('../models/invoice');
const mongoose = require('mongoose');
const { calculateCommercialTotals, roundToCents } = require('./moneyCalculator');

/**
 * Normalizes storage invoicingPeriod string into canonical cycle descriptor.
 */
function resolveBillingCycle(invoicingPeriod) {
  const raw = String(invoicingPeriod || 'monthly').trim().toLowerCase();
  if (raw === 'quarter' || raw === 'quarterly') {
    return { type: 'months', months: 3, suffix: '_Q', label: 'Quarterly' };
  }
  if (raw === 'annual' || raw === 'yearly') {
    return { type: 'months', months: 12, suffix: '_A', label: 'Annual' };
  }
  if (raw === 'weekly') {
    return { type: 'days', days: 7, suffix: '_W', label: 'Weekly' };
  }
  if (raw === 'daily') {
    return { type: 'days', days: 1, suffix: '_D', label: 'Daily' };
  }
  return { type: 'months', months: 1, suffix: '', label: 'Monthly' };
}

/**
 * Checks whether storage is configured for 'In advance' billing.
 */
function isBillInAdvance(storage) {
  const raw = String(storage?.billStorageInAdvance ?? '').trim().toLowerCase();
  return raw === 'in advance' || raw === 'true' || raw === 'yes' || raw === '1';
}

/**
 * Resolves VAT inclusion mode cleanly ('inclusive' vs 'exclusive').
 */
function resolveStorageVatMode(storage) {
  const raw = String(storage?.includingVat ?? '').trim().toLowerCase();
  if (raw.includes('including') || raw === 'inclusive' || raw === 'true' || raw === 'yes') {
    return 'inclusive';
  }
  return 'exclusive';
}

/**
 * Returns formatted period label: e.g. "2026-11" -> "November 2026", "2026-11_Q" -> "Quarterly from November 2026"
 */
function getPeriodLabel(periodKey) {
  const clean = String(periodKey || '');
  const baseDatePart = clean.split('_')[0];
  const parts = baseDatePart.split('-');
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  if (clean.endsWith('_W') || clean.endsWith('_D')) {
    return clean.endsWith('_W') ? `Week of ${baseDatePart}` : `Day ${baseDatePart}`;
  }
  const date = new Date(year, month, 1);
  const monthYear = date.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  if (clean.endsWith('_Q')) return `Quarter (${monthYear})`;
  if (clean.endsWith('_A')) return `Annual (${monthYear})`;
  return monthYear;
}

/**
 * Generates an array of monthly period keys (YYYY-MM) between startDate and endDate
 */
function generateMonthlyPeriodKeys(startDate, endDate) {
  const keys = [];
  const start = new Date(startDate);
  const end = new Date(endDate);

  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    return keys;
  }

  const cur = new Date(start.getFullYear(), start.getMonth(), 1);
  const last = new Date(end.getFullYear(), end.getMonth(), 1);

  while (cur <= last) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    keys.push(`${y}-${m}`);
    cur.setMonth(cur.getMonth() + 1);
  }

  return keys;
}

/**
 * Generates period keys according to storage.invoicingPeriod and billStorageInAdvance.
 * When billStorageInAdvance is enabled, a draft invoice is prepared up to 31 days in advance.
 */
function generateStoragePeriodKeys(storage, asOfDate) {
  const start = new Date(storage.invoicingStartDate);
  const end = new Date(asOfDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return [];

  // Advance billing prepares draft invoices up to 1 cycle / 31 days ahead
  const horizon = new Date(end.getTime());
  if (isBillInAdvance(storage)) {
    horizon.setDate(horizon.getDate() + 31);
  }

  if (start > horizon) return [];

  const cycle = resolveBillingCycle(storage.invoicingPeriod);
  const keys = [];

  if (cycle.type === 'days') {
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const last = new Date(horizon.getFullYear(), horizon.getMonth(), horizon.getDate());
    while (cur <= last) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      keys.push(`${y}-${m}-${d}${cycle.suffix}`);
      cur.setDate(cur.getDate() + cycle.days);
    }
    return keys;
  }

  const cur = new Date(start.getFullYear(), start.getMonth(), 1);
  const last = new Date(horizon.getFullYear(), horizon.getMonth(), 1);
  while (cur <= last) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    keys.push(`${y}-${m}${cycle.suffix}`);
    cur.setMonth(cur.getMonth() + cycle.months);
  }

  return keys;
}

/**
 * Computes billing line amounts for a storage unit (supports monthly/quarterly/annual + mid-month pro-rata on start month).
 *storage.price is treated as the monthly rate for Monthly/Quarterly/Annual cycles (multiplied by cycle months with part-month pro-rata).
 */
function computeStoragePeriodAmount(storage, periodKey = null) {
  const basePrice = Number(storage.price) || 0;
  const isPerVolume = Boolean(storage.invoicePerVolume);
  const volume = Number(storage.totalVolume) || Number(storage.cubicMeter) || 1;
  const cycle = resolveBillingCycle(storage.invoicingPeriod);

  let effectiveCycles = cycle.type === 'months' ? cycle.months : 1;
  let prorationFactor = 1;
  let prorationNote = '';

  if (cycle.type === 'months' && periodKey && storage.invoicingStartDate) {
    const startDt = new Date(storage.invoicingStartDate);
    if (!isNaN(startDt.getTime())) {
      const startKeyPrefix = `${startDt.getFullYear()}-${String(startDt.getMonth() + 1).padStart(2, '0')}`;
      const periodPrefix = String(periodKey).split('_')[0];
      const startDay = startDt.getDate();
      if (periodPrefix === startKeyPrefix && startDay > 1) {
        const daysInMonth = new Date(startDt.getFullYear(), startDt.getMonth() + 1, 0).getDate();
        const billableDays = Math.max(1, daysInMonth - startDay + 1);
        const startMonthFraction = billableDays / daysInMonth;
        effectiveCycles = startMonthFraction + (cycle.months - 1);
        prorationFactor = effectiveCycles / cycle.months;
        prorationNote = ` (Pro-rata: ${billableDays}/${daysInMonth} days in start month${cycle.months > 1 ? ` + ${cycle.months - 1} full month(s)` : ''})`;
      }
    }
  }

  const unitPriceProrated = roundToCents(basePrice * effectiveCycles);
  const vatRate =
    storage.vatPercentage !== null && storage.vatPercentage !== undefined
      ? Number(storage.vatPercentage)
      : 21;
  const vatMode = resolveStorageVatMode(storage);
  const qty = isPerVolume ? volume : 1;

  const calc = calculateCommercialTotals({
    items: [{ quantity: qty, price: unitPriceProrated, btw: String(vatRate), enabled: true }],
    vat: vatMode,
    discount: 0,
  });

  return {
    unitPrice: unitPriceProrated,
    quantity: qty,
    isPerVolume,
    vatMode,
    prorationFactor,
    prorationNote,
    subtotal: calc.subTotal,
    vatRate,
    vatAmount: calc.totalVat,
    total: calc.total,
    net: calc.net,
    btwString: calc.btw,
    calcItems: calc.items,
  };
}

/**
 * Scans active storage units and discovers pending/unbilled periods up to asOfDate
 * @param {Date|string} asOfDate
 * @param {string|ObjectId|null} filterStorageId
 * @returns {Promise<Array<object>>}
 */
async function findPendingStorageBillings(asOfDate = new Date(), filterStorageId = null) {
  const targetDate = new Date(asOfDate);
  const advanceHorizon = new Date(targetDate.getTime());
  advanceHorizon.setDate(advanceHorizon.getDate() + 31);

  const query = {
    deleted: { $ne: true },
    storageStatus: { $in: ['In use', 'occupied'] },
    customer: { $ne: null },
    price: { $gt: 0 },
    invoicingStartDate: { $ne: null, $lte: advanceHorizon },
  };

  if (filterStorageId && mongoose.Types.ObjectId.isValid(filterStorageId)) {
    query._id = new mongoose.Types.ObjectId(filterStorageId);
  }

  const storages = await Storage.find(query)
    .populate('customer', 'firstName lastName name email contactNumber companyName')
    .populate('warehouse', 'name')
    .lean();

  const pendingList = [];

  for (const st of storages) {
    const startDt = new Date(st.invoicingStartDate);
    if (!isBillInAdvance(st) && startDt > targetDate) {
      continue;
    }

    const billedPeriods = Array.isArray(st.invoicedPeriods) ? st.invoicedPeriods : [];
    const allEligibleKeys = generateStoragePeriodKeys(st, targetDate);

    const unbilledKeys = allEligibleKeys.filter((k) => !billedPeriods.includes(k));

    for (const pKey of unbilledKeys) {
      const financialDetails = computeStoragePeriodAmount(st, pKey);
      pendingList.push({
        storageId: st._id,
        storageCode: st.storageCode,
        storageType: st.storageType,
        cubicMeter: st.cubicMeter,
        warehouseName: st.warehouse?.name || 'Unassigned',
        customer: st.customer,
        customerId: st.customer?._id,
        storedForProject: st.storedForProject,
        invoiceReference: st.invoiceReference || `Rent - ${st.storageCode}`,
        periodKey: pKey,
        periodLabel: getPeriodLabel(pKey),
        invoicingPeriod: st.invoicingPeriod || 'Monthly',
        financials: financialDetails,
      });
    }
  }

  return pendingList;
}

/**
 * Processes pending storage billings idempotently and creates Draft invoices
 * @param {Date|string} asOfDate
 * @param {Array<string|ObjectId>|null} targetStorageIds
 * @returns {Promise<{ success: boolean, processedCount: number, totalBilledAmount: number, generatedInvoices: Array<object> }>}
 */
async function processRecurringStorageBilling(asOfDate = new Date(), targetStorageIds = null) {
  const targetDate = new Date(asOfDate);
  const pendingItems = await findPendingStorageBillings(targetDate);

  const eligibleItems =
    Array.isArray(targetStorageIds) && targetStorageIds.length > 0
      ? pendingItems.filter((item) => targetStorageIds.map(String).includes(String(item.storageId)))
      : pendingItems;

  if (eligibleItems.length === 0) {
    return {
      success: true,
      processedCount: 0,
      totalBilledAmount: 0,
      generatedInvoices: [],
      message: 'No storage billings pending for the specified cycle.',
    };
  }

  const generatedInvoices = [];
  let totalBilled = 0;

  // Group by storageId to batch-update storage documents atomically
  const itemsByStorage = {};
  for (const item of eligibleItems) {
    const sId = String(item.storageId);
    if (!itemsByStorage[sId]) {
      itemsByStorage[sId] = [];
    }
    itemsByStorage[sId].push(item);
  }

  for (const [sId, items] of Object.entries(itemsByStorage)) {
    const storageDoc = await Storage.findById(sId);
    if (!storageDoc) continue;

    const currentBilled = Array.isArray(storageDoc.invoicedPeriods) ? storageDoc.invoicedPeriods : [];
    const newlyBilledKeys = [];

    for (const item of items) {
      if (currentBilled.includes(item.periodKey) || newlyBilledKeys.includes(item.periodKey)) {
        continue; // Idempotency guard against race conditions
      }

      const existingInv = await Invoice.findOne({
        storageUnit: item.storageId,
        storagePeriodKey: item.periodKey,
      }).lean();
      if (existingInv) {
        newlyBilledKeys.push(item.periodKey);
        continue;
      }

      const invData = {
        Type: 'invoice',
        customer: item.customerId,
        job: item.storedForProject || null,
        storageUnit: item.storageId,
        storagePeriodKey: item.periodKey,
        reference: item.invoiceReference,
        Status: 'Draft',
        date: targetDate,
        year: parseInt(String(item.periodKey).split('-')[0], 10),
        vat: item.financials.vatMode || 'exclusive',
        subTotal: item.financials.subtotal,
        discount: 0,
        discountedPrice: 0,
        btw: item.financials.btwString || String(item.financials.vatAmount),
        total: item.financials.total,
        items: [
          {
            description: `Storage Rental - Unit ${item.storageCode} (${item.periodLabel})${item.financials.prorationNote || ''}`,
            quantity: item.financials.quantity,
            price: item.financials.unitPrice,
            btw: String(item.financials.vatRate),
          },
        ],
        paid: 0,
        credited: 0,
        balanceDue: item.financials.total,
        note: `Recurring ${String(item.invoicingPeriod || 'monthly').toLowerCase()} billing for ${item.periodLabel}${item.financials.prorationNote || ''}`,
      };

      try {
        const createdInvoice = new Invoice(invData);
        await createdInvoice.save();

        newlyBilledKeys.push(item.periodKey);
        totalBilled += item.financials.total;

        generatedInvoices.push({
          invoiceId: createdInvoice._id,
          storageId: item.storageId,
          storageCode: item.storageCode,
          periodKey: item.periodKey,
          periodLabel: item.periodLabel,
          total: item.financials.total,
        });
      } catch (saveErr) {
        if (saveErr && saveErr.code === 11000) {
          newlyBilledKeys.push(item.periodKey);
          continue;
        }
        throw saveErr;
      }
    }

    if (newlyBilledKeys.length > 0) {
      storageDoc.invoicedPeriods = [...currentBilled, ...newlyBilledKeys];
      storageDoc.lastInvoicedDate = targetDate;
      await storageDoc.save();
    }
  }

  return {
    success: true,
    processedCount: generatedInvoices.length,
    totalBilledAmount: Math.round(totalBilled * 100) / 100,
    generatedInvoices,
    message: `Successfully processed ${generatedInvoices.length} recurring billing cycle(s).`,
  };
}

module.exports = {
  resolveBillingCycle,
  isBillInAdvance,
  resolveStorageVatMode,
  getPeriodLabel,
  generateMonthlyPeriodKeys,
  generateStoragePeriodKeys,
  computeStoragePeriodAmount,
  findPendingStorageBillings,
  processRecurringStorageBilling,
};
