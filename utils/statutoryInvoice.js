const { roundToCents, formatFixedDecimals, calculateCommercialTotals } = require('./moneyCalculator');
const { resolveTaxRate } = require('./taxCatalog');

function formatCurrencyForPdf(amount, { symbol = '€', position = 'before', decimals = 2, currency = 'EUR' } = {}) {
  const dec = Number.isInteger(decimals) && decimals >= 0 && decimals <= 6 ? decimals : 2;
  const rounded = roundToCents(amount, dec);
  const isNeg = rounded < 0;
  const abs = Math.abs(rounded);
  const isEur = String(currency || 'EUR').toUpperCase() === 'EUR' || symbol === '€';
  let valStr;
  if (isEur) {
    const parts = formatFixedDecimals(abs, dec).split('.');
    const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    valStr = parts.length > 1 ? `${intPart},${parts[1]}` : intPart;
  } else {
    valStr = abs.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  const signedVal = isNeg ? `-${valStr}` : valStr;
  return position === 'after' ? `${signedVal} ${symbol}` : `${symbol} ${signedVal}`;
}

const APPROVED_COMPANY_DETAILS = {
  companyName: 'Universal Movers B.V.',
  companyAddress: '',
  companyState: '',
  companyPostalCode: '',
  companyCountry: 'Netherlands',
  companyEmail: '',
  companyPhone: '',
  companyWebsite: '',
  companyRegNumber: '',
  companyVatNumber: '',
  companyTaxNumber: '',
  kvkNumber: '',
  btwNumber: '',
  bankName: '',
  iban: '',
  bic: '',
  logoUrl: 'https://pub-5a1825f2dbec4d2eb0b6c533f4b0fa5f.r2.dev/logos/universal_movers_logo.png',
};

const { formatAmsterdamDate } = require('./timezoneUtil');

function formatDutchDate(val) {
  return formatAmsterdamDate(val);
}

function formatCustomerAddress(addr) {
  if (!addr) return '';
  if (typeof addr === 'string') return addr;
  if (Array.isArray(addr)) {
    if (addr.length === 0) return '';
    addr = addr[0];
  }
  if (typeof addr === 'object' && addr !== null) {
    const street = [addr.street, addr.houseNumber, addr.addition].filter(Boolean).join(' ');
    const zip = addr.postcode || addr.postalCode || '';
    const postCity = [zip, addr.city].filter(Boolean).join(' ');
    const parts = [
      street,
      postCity,
      addr.country || 'Netherlands'
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : '';
  }
  return String(addr);
}

function computeStatutoryTaxBreakdown(items = [], subTotal = 0, discountAmount = 0, vatMode = 'exclusive') {
  const breakdownMap = {};

  (items || []).forEach(item => {
    if (!item || item.enabled === false || item.enabled === 'false') return;
    const rate = resolveTaxRate ? resolveTaxRate(item.btw) : (Number(item.btw) || 0);
    const rawQty = item.quantity;
    const qty = (rawQty !== undefined && rawQty !== null && rawQty !== '') ? Number(rawQty) : 0;
    const rawPrice = item.price;
    const price = (rawPrice !== undefined && rawPrice !== null && rawPrice !== '') ? Number(rawPrice) : 0;
    const lineTotal = roundToCents(qty * price);

    if (!breakdownMap[rate]) {
      breakdownMap[rate] = {
        rate,
        grossBase: 0,
      };
    }
    breakdownMap[rate].grossBase = roundToCents(breakdownMap[rate].grossBase + lineTotal);
  });

  const rates = Object.keys(breakdownMap).sort((a, b) => Number(b) - Number(a));
  const subTotalNum = Number(subTotal) || 0;
  const discNum = Number(discountAmount) || 0;
  const isInclusive = String(vatMode).toLowerCase() === 'inclusive';

  return rates.map(rateStr => {
    const rate = Number(rateStr);
    const gross = breakdownMap[rateStr].grossBase;
    const proportion = subTotalNum > 0 ? (gross / subTotalNum) : 0;
    const discountedTier = roundToCents(gross - (discNum * proportion));

    let netBase = 0;
    let vatAmount = 0;
    let grossAmount = 0;

    if (isInclusive) {
      grossAmount = discountedTier;
      netBase = roundToCents(grossAmount / (1 + (rate / 100)));
      vatAmount = roundToCents(grossAmount - netBase);
    } else {
      netBase = discountedTier;
      vatAmount = roundToCents(netBase * (rate / 100));
      grossAmount = roundToCents(netBase + vatAmount);
    }

    let rateLabel = `${rate}% Btw`;
    if (rate === 21) {
      rateLabel = '21% (Standaard tarief)';
    } else if (rate === 9) {
      rateLabel = '9% (Verlaagd tarief)';
    } else if (rate === 0) {
      rateLabel = '0% (Vrijgesteld / Btw verlegd)';
    }

    return {
      rate,
      rateLabel,
      grossBase: gross,
      netBase,
      vatAmount,
      grossAmount,
    };
  });
}

function generateBtwSpecificationHtml(breakdown = [], sym = '€', fmtFn) {
  if (!breakdown || breakdown.length === 0) return '';
  const fmt = fmtFn || ((n) => formatCurrencyForPdf(n, { symbol: sym }));

  const rows = breakdown.map(b => `
    <tr style="border-bottom: 1px solid #e2e8f0; font-size: 11px;">
      <td style="padding: 6px 8px;">${b.rateLabel}</td>
      <td style="padding: 6px 8px; text-align: right;">${fmt(b.netBase)}</td>
      <td style="padding: 6px 8px; text-align: right;">${fmt(b.vatAmount)}</td>
      <td style="padding: 6px 8px; text-align: right;">${fmt(b.grossAmount)}</td>
    </tr>
  `).join('');

  return `
    <div style="margin-top: 20px; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; background: #fafafa;">
      <div style="padding: 6px 10px; background: #f1f5f9; font-weight: bold; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #334155;">
        Btw-Specificatie (Belastingdienst Statutory Breakdown)
      </div>
      <table style="width: 100%; border-collapse: collapse;">
        <thead>
          <tr style="border-bottom: 2px solid #cbd5e1; font-size: 10px; text-transform: uppercase; color: #64748b;">
            <th style="padding: 6px 8px; text-align: left;">Btw-Tarief</th>
            <th style="padding: 6px 8px; text-align: right;">Grondslag (Netto)</th>
            <th style="padding: 6px 8px; text-align: right;">Btw-Bedrag</th>
            <th style="padding: 6px 8px; text-align: right;">Totaal incl. Btw</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </div>
  `;
}

function generatePaymentInstructionsHtml(company = {}, sym = '€') {
  const c = { ...APPROVED_COMPANY_DETAILS, ...(company && typeof company.toObject === 'function' ? company.toObject() : company) };
  const bankParts = [
    c.bankName ? `Bank: <strong>${c.bankName}</strong>` : '',
    c.iban ? `IBAN: <strong>${c.iban}</strong>` : '',
    c.bic ? `BIC/SWIFT: <strong>${c.bic}</strong>` : '',
  ].filter(Boolean);
  const kvk = c.kvkNumber || c.companyRegNumber || '';
  const btw = c.btwNumber || c.companyVatNumber || c.companyTaxNumber || '';
  const regParts = [
    kvk ? `KVK-nummer: <strong>${kvk}</strong>` : '',
    btw ? `Btw-identificatienummer: <strong>${btw}</strong>` : '',
  ].filter(Boolean);
  if (bankParts.length === 0 && regParts.length === 0) return '';
  return `
    <div style="margin-top: 15px; padding: 10px 14px; border: 1px solid #cbd5e1; border-radius: 6px; background: #f8fafc; font-size: 11px; line-height: 1.5; color: #334155;">
      <strong>Betalingsinstructies (Payment Details):</strong><br/>
      ${bankParts.length > 0 ? bankParts.join(' &bull; ') + '<br/>' : ''}
      ${regParts.join(' &bull; ')}
    </div>
  `;
}

function generateTotalsBreakdownHtml(invoice = {}, sym = '€', fmtFn, locale = 'en') {
  const fmt = fmtFn || ((n) => formatCurrencyForPdf(n, { symbol: sym }));
  const isNl = String(locale || 'en').toLowerCase().startsWith('nl');
  const subTotal = Number(invoice.subTotal !== undefined ? invoice.subTotal : (invoice.subtotal || 0));
  const discountPct = Number(invoice.discount || 0);
  const discountedPrice = Number(invoice.discountedPrice !== undefined ? invoice.discountedPrice : (discountPct > 0 ? (subTotal * discountPct / 100) : 0));
  const net = Number(invoice.net !== undefined ? invoice.net : (subTotal - discountedPrice));
  const btw = Number(invoice.btw !== undefined ? invoice.btw : (invoice.totalVat || 0));
  const total = Number(invoice.total !== undefined ? invoice.total : (net + btw));
  const isInclusive = String(invoice.vat || invoice.vatType || '').toLowerCase() === 'inclusive';

  const hasDiscount = discountPct > 0 || discountedPrice > 0;

  return `
    <div class="totals-card" style="margin-left: auto; width: 300px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px 16px; margin-bottom: 25px; font-size: 13px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
      <div class="total-row" style="display: flex; justify-content: space-between; padding: 4px 0; color: #475569;">
        <span>${isNl ? 'Subtotaal' : 'Subtotal'} (${isInclusive ? 'Incl. BTW' : 'Excl. BTW'}):</span>
        <span style="font-weight: 600; color: #1e293b;">${fmt(subTotal)}</span>
      </div>
      ${hasDiscount ? `
      <div class="total-row" style="display: flex; justify-content: space-between; padding: 4px 0; color: #dc2626;">
        <span>${isNl ? 'Korting' : 'Discount'} (${discountPct}%):</span>
        <span style="font-weight: 600;">-${fmt(discountedPrice)}</span>
      </div>
      <div class="total-row" style="display: flex; justify-content: space-between; padding: 4px 0; color: #475569; border-top: 1px dashed #cbd5e1; margin-top: 2px; padding-top: 4px;">
        <span>${isNl ? 'Netto grondslag' : 'Net Taxable Base'}:</span>
        <span style="font-weight: 600; color: #1e293b;">${fmt(net)}</span>
      </div>
      ` : ''}
      <div class="total-row" style="display: flex; justify-content: space-between; padding: 4px 0; color: #475569;">
        <span>${isInclusive ? (isNl ? 'Waarvan BTW (incl.)' : 'Included BTW') : (isNl ? 'BTW' : 'BTW (Tax)')}:</span>
        <span style="font-weight: 600; color: #1e293b;">${isInclusive ? fmt(btw) : `+${fmt(btw)}`}</span>
      </div>
      <div class="total-row grand" style="display: flex; justify-content: space-between; border-top: 2px solid #3c50e0; margin-top: 8px; padding-top: 8px; font-size: 15px; font-weight: 800; color: #0f172a;">
        <span>${isNl ? 'Totaalbedrag' : 'Total Amount'}${isInclusive ? ' (Incl. BTW)' : ''}:</span>
        <span>${fmt(total)}</span>
      </div>
    </div>
  `;
}

function sanitizeLegalPdfHtml(html, { isNl = false, dueDate = '', serviceDate = '' } = {}) {
  if (!html || typeof html !== 'string') return html;
  let out = html;

  // 1. Remove "Upon Receipt" / misleading immediate-payment placeholder
  const termReplacement = dueDate
    ? (isNl ? `Binnen 14 dagen (uiterlijk ${dueDate})` : `Net 14 days (Due ${dueDate})`)
    : (isNl ? 'Binnen 14 dagen' : 'Net 14 days');
  out = out.replace(/\bUpon Receipt\b/gi, termReplacement);

  // 2. Remove duplicate Tax/VAT wording
  out = out.replace(/Tax\s*\/\s*VAT\s*\(BTW\)/gi, 'BTW');
  out = out.replace(/Tax\s*\/\s*VAT/gi, 'BTW');
  out = out.replace(/BTW\s*\(Tax\)/gi, 'BTW');

  // 3. Inject Service Date / Leveringsdatum in Document Reference if missing
  if (serviceDate && !/Service Date|Leveringsdatum|Uitvoerdatum/i.test(out)) {
    const label = isNl ? 'Leveringsdatum:' : 'Service Date:';
    const serviceLine = `<div style="margin-top:2px;"><strong>${label}</strong> ${serviceDate}</div>`;
    const issueRowRegex = /((?:<(?:div|p)[^>]*>\s*)?(?:<strong[^>]*>)?(?:Issue Date:|Factuurdatum:|Offertedatum:)(?:<\/strong>)?[^<\r\n]*(?:<\/(?:div|p)>|<br\s*\/?>))/i;
    if (issueRowRegex.test(out)) {
      out = out.replace(issueRowRegex, `$1${serviceLine}`);
    }
  }

  return out;
}

module.exports = {
  APPROVED_COMPANY_DETAILS,
  formatDutchDate,
  formatCustomerAddress,
  formatCurrencyForPdf,
  computeStatutoryTaxBreakdown,
  generateBtwSpecificationHtml,
  generatePaymentInstructionsHtml,
  generateTotalsBreakdownHtml,
  sanitizeLegalPdfHtml,
};
