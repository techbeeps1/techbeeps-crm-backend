/**
 * Authoritative Commercial Money Calculation Contract (EXEC-15)
 * Standardized arithmetic engine conforming strictly to Dutch statutory commercial invoicing & VAT rules.
 * 
 * Rules:
 * 1. Decimal half-up (half away from zero) cents rounding at approved boundaries (1.005 -> 1.01, -1.005 -> -1.01).
 * 2. Strict zero preservation: 0 is a valid quantity or price; never fall back to 1.
 * 3. Supports both 'exclusive' (Net base) and 'inclusive' (Gross base) VAT treatments.
 * 4. Multi-tier VAT support (21% standard, 9% reduced, 0% reverse/exempt).
 * 5. Proportional discount allocation across tax tiers.
 */

const { resolveTaxRate, resolveTaxCode, isValidTaxInput } = require('./taxCatalog');

function isFiniteNonNegative(val) {
  if (val === undefined || val === null || val === '') return true;
  if (typeof val === 'boolean') return false;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0;
}

/**
 * Validates commercial calculation inputs (Task 75 [B13]).
 * Rejects text quantities/prices, Infinity/NaN, negative numbers, 0 movers, and invalid tax text.
 */
function validateCommercialPayload(payload = {}) {
  const errors = [];
  if (!payload || typeof payload !== 'object') {
    return { valid: true, errors: [] };
  }

  if (payload.discount !== undefined && payload.discount !== null && payload.discount !== '') {
    const disc = Number(payload.discount);
    if (!Number.isFinite(disc) || disc < 0 || disc > 100) {
      errors.push('Discount must be a finite number between 0 and 100.');
    }
  }

  const moverCandidates = [
    payload.movers,
    payload.crewCount,
    payload.numberOfMovers,
    payload.relocation?.numberOfMovers,
    payload.relocation?.movers,
    payload.pricingJob?.movers,
    payload.jobinput?.movers,
    payload.jobinput?.numberOfMovers,
    payload.jobinput?.dynamicFields?.movers,
    payload.jobinput?.dynamicFields?.numberOfMovers,
  ];
  if (payload.jobinput && typeof payload.jobinput === 'object') {
    Object.entries(payload.jobinput).forEach(([k, v]) => {
      if (/mover/i.test(k)) moverCandidates.push(v);
    });
  }
  for (const mv of moverCandidates) {
    if (mv !== undefined && mv !== null && mv !== '') {
      const mNum = Number(mv);
      if (!Number.isFinite(mNum) || mNum < 1) {
        errors.push('Number of movers must be a finite number of at least 1.');
      }
    }
  }

  if (Array.isArray(payload.items)) {
    payload.items.forEach((rawItem, idx) => {
      const item = rawItem || {};
      const row = idx + 1;
      if (!isFiniteNonNegative(item.quantity)) {
        errors.push(`Line ${row}: quantity "${item.quantity}" must be a valid non-negative finite number.`);
      }
      if (!isFiniteNonNegative(item.price)) {
        errors.push(`Line ${row}: price "${item.price}" must be a valid non-negative finite number.`);
      }
      if (item.btw !== undefined && item.btw !== null && item.btw !== '' && !isValidTaxInput(item.btw)) {
        errors.push(`Line ${row}: tax "${item.btw}" is invalid. Use 21%, 9%, or 0% (or standard tax codes).`);
      }
      if (item.manualOverride === true || item.manualOverride === 'true') {
        const lineReason = String(item.manualReason || item.overrideReason || payload.overrideReason || payload.manualReason || '').trim();
        if (!lineReason) {
          errors.push(`Line ${row}: a manual override requires a reason (manualReason).`);
        }
      }
    });
  }

  const hasPerJobSettingsOverride =
    Boolean(payload.settingsOverrides && typeof payload.settingsOverrides === 'object' && Object.keys(payload.settingsOverrides).length > 0);
  const hasExplicitJobOverride =
    payload.manualOverride === true ||
    payload.manualOverride === 'true' ||
    payload.isOverride === true ||
    payload.priceOverride === true ||
    (payload.overridePrice !== undefined && payload.overridePrice !== null && payload.overridePrice !== '') ||
    hasPerJobSettingsOverride;

  if (hasExplicitJobOverride) {
    const jobReason = String(payload.overrideReason || payload.manualReason || payload.discount_description || '').trim();
    if (!jobReason) {
      errors.push('A per-job price or settings override requires an explanation/reason.');
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Authoritative Netherlands / EU commercial rounding: Decimal Half-Up (half away from zero).
 * Eliminates IEEE-754 binary float drift (e.g. 1.005 -> 1.01, 100.005 -> 100.01, -1.005 -> -1.01).
 */
function roundToCents(amount, decimals = 2) {
  if (typeof amount === 'boolean') return 0;
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return 0;
  const d = Number.isInteger(decimals) && decimals >= 0 && decimals <= 6 ? decimals : 2;
  const sign = num < 0 ? -1 : 1;
  const clean = Number(Math.abs(num).toPrecision(14));
  if (!Number.isFinite(clean) || clean === 0) return 0;
  const str = clean.toString();
  let shifted;
  if (str.includes('e') || str.includes('E')) {
    const [mantissa, exp] = str.toLowerCase().split('e');
    shifted = Number(`${mantissa}e${Number(exp) + d}`);
  } else {
    shifted = Number(`${str}e${d}`);
  }
  const rounded = Math.round(shifted);
  const result = sign * Number(`${rounded}e-${d}`);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Formats an amount with fixed decimal places AFTER authoritative decimal half-up rounding.
 */
function formatFixedDecimals(amount, decimals = 2) {
  const d = Number.isInteger(decimals) && decimals >= 0 && decimals <= 6 ? decimals : 2;
  return roundToCents(amount, d).toFixed(d);
}

function parseRate(rate) {
  return resolveTaxRate(rate);
}

function calculateCommercialTotals(payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  const rawVat = String(payload.vat || payload.vatType || '').toLowerCase();
  const isInclusive = rawVat === 'inclusive';
  
  // 1. Calculate raw item amounts and subtotal
  let grossSubtotal = 0;
  const processedItems = items.map(rawItem => {
    const item = (rawItem && typeof rawItem.toObject === 'function')
      ? rawItem.toObject()
      : (rawItem && rawItem._doc ? { ...rawItem._doc } : (rawItem || {}));
    const isEnabled = item.enabled !== false && item.enabled !== 'false';
    const rawQty = item.quantity;
    const qty = (rawQty !== undefined && rawQty !== null && rawQty !== '') ? Number(rawQty) : 0;
    const rawPrice = item.price;
    const price = (rawPrice !== undefined && rawPrice !== null && rawPrice !== '') ? Number(rawPrice) : 0;
    const lineTotal = isEnabled ? roundToCents(qty * price) : 0;
    grossSubtotal += lineTotal;
    
    return {
      ...item,
      enabled: isEnabled,
      quantity: isNaN(qty) ? 0 : qty,
      price: isNaN(price) ? 0 : price,
      lineTotal,
      btw: item.btw !== undefined && item.btw !== null ? String(item.btw) : '21',
      description: item.description !== undefined && item.description !== null
        ? String(item.description)
        : (item.salesgroup && typeof item.salesgroup === 'object' && item.salesgroup.name ? item.salesgroup.name : '')
    };
  });
  
  grossSubtotal = roundToCents(grossSubtotal);
  
  // 2. Discount handling
  let discountPct = 0;
  if (payload.discount !== undefined && payload.discount !== null && payload.discount !== '') {
    discountPct = Number(payload.discount);
    if (isNaN(discountPct)) discountPct = 0;
  }
  
  let discountAmount = 0;
  if (discountPct > 0) {
    discountAmount = roundToCents(grossSubtotal * (discountPct / 100));
  } else if (payload.discountedPrice !== undefined && payload.discountedPrice !== null && Number(payload.discountedPrice) > 0) {
    discountAmount = roundToCents(Number(payload.discountedPrice));
    if (grossSubtotal > 0) {
      discountPct = roundToCents((discountAmount / grossSubtotal) * 100);
    }
  }

  // Cap discount at grossSubtotal
  if (discountAmount > grossSubtotal) {
    discountAmount = grossSubtotal;
  }

  const discountFactor = grossSubtotal > 0 ? (1 - (discountAmount / grossSubtotal)) : 1;

  // 3. Tax and Net calculation
  let totalNet = 0;
  let totalVat = 0;
  let totalPayable = 0;

  if (isInclusive) {
    // INCLUSIVE: Items already include VAT
    totalPayable = roundToCents(grossSubtotal - discountAmount);
    let sumNet = 0;
    processedItems.forEach(item => {
      const discountedGross = item.lineTotal * discountFactor;
      const vatRate = parseRate(item.btw);
      const itemNet = discountedGross / (1 + (vatRate / 100));
      sumNet += itemNet;
    });

    totalNet = roundToCents(sumNet);
    totalVat = roundToCents(totalPayable - totalNet);
  } else {
    // EXCLUSIVE: Items are Net, VAT is added on top
    const discountedBase = roundToCents(grossSubtotal - discountAmount);
    totalNet = discountedBase;

    let sumVat = 0;
    processedItems.forEach(item => {
      const discountedNet = item.lineTotal * discountFactor;
      const vatRate = parseRate(item.btw);
      const itemVat = discountedNet * (vatRate / 100);
      sumVat += itemVat;
    });

    totalVat = roundToCents(sumVat);
    totalPayable = roundToCents(totalNet + totalVat);
  }

  return {
    items: processedItems,
    vat: isInclusive ? 'inclusive' : 'exclusive',
    subTotal: grossSubtotal,
    discount: discountPct,
    discountedPrice: discountAmount,
    btw: formatFixedDecimals(totalVat, 2),
    total: totalPayable,
    net: totalNet,
    totalVat,
  };
}

module.exports = {
  roundToCents,
  formatFixedDecimals,
  parseRate,
  calculateCommercialTotals,
  validateCommercialPayload,
};
