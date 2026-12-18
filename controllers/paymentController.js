const mongoose = require('mongoose');
const Payment = require('../models/PaymentRecordModel');
const Invoice = require('../models/invoice');
const FinancialAuditLog = require('../models/financialAuditModel');
const { calculateInvoiceBalance, syncInvoiceLedgerBalance, roundToCents } = require('../utils/financialLedger');
const { getNextCreditNoteIndex, getNextReversalIndex, isStagingEnvironment } = require('../utils/sequenceGenerator');
const { logFinancialEvent } = require('../utils/auditLogger');
const { resolveTaxRate } = require('../utils/taxCatalog');
const { computeStatutoryTaxBreakdown, formatCurrencyForPdf } = require('../utils/statutoryInvoice');
const { formatFixedDecimals } = require('../utils/moneyCalculator');

/**
 * Pro-rata multi-rate VAT reconciliation for Credit Notes against the original invoice.
 */
function calculateProRataCreditTaxBreakdown(invoice, creditGrossAmount) {
  const cleanAmount = roundToCents(creditGrossAmount);
  const items = Array.isArray(invoice?.items)
    ? invoice.items.filter((it) => it && it.enabled !== false && it.enabled !== 'false')
    : [];

  if (items.length > 0) {
    const normalizedItems = items.map((it) => {
      const hasQtyPrice = it.quantity !== undefined && it.price !== undefined;
      const qty = hasQtyPrice ? (Number(it.quantity) || 0) : 1;
      const price = hasQtyPrice ? (Number(it.price) || 0) : (Number(it.lineTotal ?? it.total) || 0);
      const rawTax = it.btw ?? it.tax ?? it.vatPercentage ?? invoice?.taxPercent ?? invoice?.btw ?? 21;
      return {
        quantity: qty,
        price,
        btw: resolveTaxRate(rawTax),
      };
    });

    const rawSubTotal = normalizedItems.reduce((s, it) => s + roundToCents(it.quantity * it.price), 0);
    const subTotal = Number(invoice?.subTotal ?? invoice?.subtotal) > 0
      ? Number(invoice.subTotal ?? invoice.subtotal)
      : rawSubTotal;
    const discountAmount = Number(invoice?.discountedPrice) > 0
      ? Number(invoice.discountedPrice)
      : (Number(invoice?.discount) > 0 ? roundToCents(subTotal * (Number(invoice.discount) / 100)) : 0);

    const tiers = computeStatutoryTaxBreakdown(normalizedItems, subTotal, discountAmount, invoice?.vat || 'exclusive');
    const totalGross = roundToCents(tiers.reduce((s, t) => s + (Number(t.grossAmount) || 0), 0));

    if (totalGross > 0 && tiers.length > 0) {
      let runningGross = 0;
      const breakdown = tiers.map((tier, idx) => {
        const isLast = idx === tiers.length - 1;
        const tierGross = isLast
          ? roundToCents(cleanAmount - runningGross)
          : roundToCents(cleanAmount * ((Number(tier.grossAmount) || 0) / totalGross));
        runningGross = roundToCents(runningGross + tierGross);

        const tierNet = roundToCents(tierGross / (1 + tier.rate / 100));
        const tierVat = roundToCents(tierGross - tierNet);
        return {
          rate: tier.rate,
          rateLabel: tier.rateLabel || `${tier.rate}% BTW`,
          grossAmount: tierGross,
          netAmount: tierNet,
          vatAmount: tierVat,
        };
      }).filter((t) => t.grossAmount > 0);

      if (breakdown.length > 0) {
        const netAmount = roundToCents(breakdown.reduce((s, b) => s + b.netAmount, 0));
        const taxAmount = roundToCents(cleanAmount - netAmount);
        const taxRate = breakdown.length === 1
          ? breakdown[0].rate
          : (netAmount > 0 ? roundToCents((taxAmount / netAmount) * 100) : 0);
        return { taxRate, netAmount, taxAmount, taxBreakdown: breakdown };
      }
    }
  }

  // Fallback when invoice has no item breakdown
  const fallbackRate = invoice?.taxPercent !== undefined && invoice?.taxPercent !== null
    ? resolveTaxRate(invoice.taxPercent)
    : resolveTaxRate(invoice?.btw ?? 21);
  const netAmount = roundToCents(cleanAmount / (1 + fallbackRate / 100));
  const taxAmount = roundToCents(cleanAmount - netAmount);
  return {
    taxRate: fallbackRate,
    netAmount,
    taxAmount,
    taxBreakdown: [{
      rate: fallbackRate,
      rateLabel: `${fallbackRate}% BTW`,
      grossAmount: cleanAmount,
      netAmount,
      vatAmount: taxAmount,
    }],
  };
}

/**
 * Record a payment against an invoice.
 * Guaranteed idempotency, double-billing debounce, server overpayment guard, and ledger audit logging.
 */
const recordPayment = async (req, res) => {
  const { invoiceId, date, amount, paymentMode, description, reference } = req.body;
  try {
    const rawAmt = Number(amount);
    if (!rawAmt || isNaN(rawAmt) || rawAmt <= 0) {
      return res.status(400).json({ message: 'Payment amount must be a positive number greater than 0.' });
    }
    const cleanAmount = roundToCents(rawAmt);

    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    // 1. Idempotency Key Guard
    const idempotencyKey = req.headers['x-idempotency-key'] || req.body.idempotencyKey;
    if (idempotencyKey) {
      const existingByKey = await Payment.findOne({ idempotencyKey });
      if (existingByKey) {
        console.log(`[Idempotency] Returning existing payment ${existingByKey._id} for key ${idempotencyKey}`);
        const currentBalance = await calculateInvoiceBalance(invoice);
        return res.status(200).json({
          message: 'This payment has already been recorded.',
          payment: existingByKey,
          balanceInfo: currentBalance,
        });
      }
    }

    // 2. Server Double-Click Window Debounce (3-second window)
    if (!req.headers['x-allow-duplicate']) {
      const threeSecAgo = new Date(Date.now() - 3000);
      const duplicateRecent = await Payment.findOne({
        invoiceId,
        amount: cleanAmount,
        paymentMode: paymentMode || 'bank_transfer',
        createdAt: { $gte: threeSecAgo }
      });
      if (duplicateRecent) {
        console.log(`[PaymentDebounce] Rapid duplicate click intercepted. Returning existing payment ${duplicateRecent._id}`);
        const currentBalance = await calculateInvoiceBalance(invoice);
        return res.status(200).json({
          message: 'This payment was just recorded.',
          payment: duplicateRecent,
          balanceInfo: currentBalance,
        });
      }
    }

    // 3. Server Overpayment Guard
    const balanceInfoBefore = await calculateInvoiceBalance(invoice);
    if (cleanAmount > balanceInfoBefore.balanceDue + 0.005) {
      const openFormatted = formatFixedDecimals(balanceInfoBefore.balanceDue, 2).replace('.', ',');
      const enteredFormatted = formatFixedDecimals(cleanAmount, 2).replace('.', ',');
      const friendlyMsg = balanceInfoBefore.balanceDue <= 0
        ? 'This invoice is already fully paid or credited (open balance: €0,00).'
        : `The payment amount (€${enteredFormatted}) is higher than the open balance (€${openFormatted}). Please enter €${openFormatted} or less.`;
      return res.status(400).json({
        message: friendlyMsg,
        remainingBalance: balanceInfoBefore.balanceDue,
      });
    }

    // 4. Create and Save Payment Event with Atomic Transaction
    const actorId = req.user?._id || req.user?.id;
    const actorName = req.user?.username || req.user?.email || 'System';

    let session = null;
    try {
      session = await mongoose.startSession();
      session.startTransaction();
    } catch {
      session = null;
    }

    try {
      const payment = new Payment({
        invoiceId,
        amount: cleanAmount,
        date: date ? new Date(date) : new Date(),
        paymentMode: paymentMode || 'bank_transfer',
        type: 'payment',
        status: 'completed',
        currency: 'EUR',
        recordedBy: actorId,
        authorName: actorName,
        reference: reference || '',
        description: description || '',
        idempotencyKey: idempotencyKey || undefined,
      });
      await payment.save(session ? { session } : undefined);

      // 5. Synchronize Invoice Document with Authoritative Ledger
      const { invoice: updatedInvoice, balanceInfo } = await syncInvoiceLedgerBalance(invoiceId, session);

      // 6. Append Immutable Financial Audit Log
      await logFinancialEvent({
        entityType: 'PAYMENT',
        entityId: String(payment._id),
        action: 'PAYMENT_RECORDED',
        amount: cleanAmount,
        currency: 'EUR',
        req,
        reason: description || 'Payment recorded',
        before: { balanceDue: balanceInfoBefore.balanceDue, paid: balanceInfoBefore.totalPaid },
        after: { balanceDue: balanceInfo.balanceDue, paid: balanceInfo.totalPaid },
        metadata: { invoiceId, invoiceIndex: invoice.index, paymentMode },
      });

      if (session) {
        await session.commitTransaction();
      }

      return res.status(201).json({
        message: 'Payment recorded successfully',
        payment,
        balanceInfo,
        invoice: updatedInvoice,
      });
    } catch (innerErr) {
      if (session) {
        await session.abortTransaction();
      }
      throw innerErr;
    } finally {
      if (session) {
        session.endSession();
      }
    }
  } catch (error) {
    console.error('recordPayment error:', error);
    return res.status(500).json({ message: 'Error recording payment', error: error.message });
  }
};

/**
 * Reverse a previously recorded payment.
 * Creates an append-only reversal event, marks the original payment as reversed,
 * and restores the invoice balance.
 */
const reversePayment = async (req, res) => {
  const { paymentId } = req.params;
  const trimmedReason = String(req.body?.reason || '').trim();

  if (!trimmedReason) {
    return res.status(400).json({ message: 'A reason is required to reverse a payment.' });
  }

  try {
    const originalPayment = await Payment.findById(paymentId);
    if (!originalPayment) {
      return res.status(404).json({ message: 'Payment record not found' });
    }

    if (originalPayment.status === 'reversed') {
      return res.status(400).json({ message: 'This payment has already been reversed.' });
    }

    if (originalPayment.type !== 'payment') {
      return res.status(400).json({ message: `Cannot reverse a record of type ${originalPayment.type}.` });
    }

    const actorId = req.user?._id || req.user?.id;
    const actorName = req.user?.username || req.user?.email || 'System';

    let session = null;
    try {
      session = await mongoose.startSession();
      session.startTransaction();
    } catch {
      session = null;
    }

    try {
      // 1. Mark original payment as reversed
      originalPayment.status = 'reversed';
      originalPayment.reversalReason = trimmedReason;
      await originalPayment.save(session ? { session } : undefined);

      // Allocate atomic sequence index: REV-YYYY/XXXX
      const linkedInvoice = await Invoice.findById(originalPayment.invoiceId).lean();
      const isStaging = typeof linkedInvoice?.isStaging === 'boolean' ? linkedInvoice.isStaging : isStagingEnvironment();
      const reversalIndex = await getNextReversalIndex(isStaging, new Date().getFullYear());

      // 2. Create append-only reversal record in the ledger
      const reversalRecord = new Payment({
        invoiceId: originalPayment.invoiceId,
        amount: -originalPayment.amount,
        date: new Date(),
        paymentMode: originalPayment.paymentMode,
        type: 'reversal',
        status: 'completed',
        currency: originalPayment.currency || 'EUR',
        recordedBy: actorId,
        authorName: actorName,
        reversalOf: originalPayment._id,
        reversalIndex,
        reversalReason: trimmedReason,
        description: `Reversal ${reversalIndex} of payment dated ${originalPayment.date?.toISOString()?.split('T')[0]}: ${trimmedReason}`,
      });
      await reversalRecord.save(session ? { session } : undefined);

      // 3. Synchronize Invoice Document with Authoritative Ledger
      const { invoice: updatedInvoice, balanceInfo } = await syncInvoiceLedgerBalance(originalPayment.invoiceId, session);

      // 4. Log Audit Event
      await logFinancialEvent({
        entityType: 'PAYMENT',
        entityId: String(originalPayment._id),
        action: 'PAYMENT_REVERSED',
        amount: originalPayment.amount,
        currency: 'EUR',
        req,
        reason: trimmedReason,
        metadata: { originalPaymentId: originalPayment._id, reversalRecordId: reversalRecord._id, reversalIndex },
      });

      if (session) {
        await session.commitTransaction();
      }

      return res.status(200).json({
        message: 'Payment reversed successfully',
        reversalRecord,
        balanceInfo,
        invoice: updatedInvoice,
      });
    } catch (innerErr) {
      if (session) {
        await session.abortTransaction();
      }
      throw innerErr;
    } finally {
      if (session) {
        session.endSession();
      }
    }
  } catch (error) {
    console.error('reversePayment error:', error);
    return res.status(500).json({ message: 'Error reversing payment', error: error.message });
  }
};

/**
 * Issue a Credit Note against an invoice.
 * Generates an atomic sequential CN number, reconciles pro-rata VAT,
 * and deducts the balance due.
 */
const issueCreditNote = async (req, res) => {
  const { invoiceId, amount, reason, date } = req.body;
  const trimmedReason = String(reason || '').trim();
  if (!trimmedReason) {
    return res.status(400).json({ message: 'A reason is required to issue a credit note.' });
  }
  try {
    const rawAmt = Number(amount);
    if (!rawAmt || isNaN(rawAmt) || rawAmt <= 0) {
      return res.status(400).json({ message: 'Credit note amount must be a positive number greater than 0.' });
    }
    const cleanAmount = roundToCents(rawAmt);

    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    const balanceInfoBefore = await calculateInvoiceBalance(invoice);
    if (cleanAmount > balanceInfoBefore.balanceDue + 0.005) {
      const openFormatted = formatFixedDecimals(balanceInfoBefore.balanceDue, 2).replace('.', ',');
      const enteredFormatted = formatFixedDecimals(cleanAmount, 2).replace('.', ',');
      const friendlyMsg = balanceInfoBefore.balanceDue <= 0
        ? 'This invoice has no remaining open balance to credit (€0,00).'
        : `The credit note amount (€${enteredFormatted}) is higher than the open balance (€${openFormatted}). Please enter €${openFormatted} or less.`;
      return res.status(400).json({
        message: friendlyMsg,
      });
    }

    // Determine pro-rata multi-rate VAT reconciliation from original invoice items
    const { taxRate, netAmount, taxAmount, taxBreakdown } = calculateProRataCreditTaxBreakdown(invoice, cleanAmount);

    // Allocate atomic sequence index: CN-YYYY/XXXX
    const { isStagingEnvironment } = require('../utils/sequenceGenerator');
    const isStaging = typeof invoice.isStaging === 'boolean' ? invoice.isStaging : isStagingEnvironment();
    const currentYear = new Date().getFullYear();
    const creditNoteIndex = await getNextCreditNoteIndex(isStaging, currentYear);

    const actorId = req.user?._id || req.user?.id;
    const actorName = req.user?.username || req.user?.email || 'System';

    let session = null;
    try {
      session = await mongoose.startSession();
      session.startTransaction();
    } catch {
      session = null;
    }

    try {
      const creditNote = new Payment({
        invoiceId,
        amount: cleanAmount,
        date: date ? new Date(date) : new Date(),
        paymentMode: 'credit_deduction',
        type: 'credit_note',
        status: 'completed',
        currency: 'EUR',
        recordedBy: actorId,
        authorName: actorName,
        creditNoteIndex,
        taxRate,
        taxAmount,
        netAmount,
        taxBreakdown,
        description: trimmedReason,
      });
      await creditNote.save(session ? { session } : undefined);

      // Synchronize Invoice Document with Authoritative Ledger
      const { invoice: updatedInvoice, balanceInfo } = await syncInvoiceLedgerBalance(invoiceId, session);

      // Audit Event
      await logFinancialEvent({
        entityType: 'CREDIT_NOTE',
        entityId: String(creditNote._id),
        action: 'CREDIT_NOTE_ISSUED',
        amount: cleanAmount,
        currency: 'EUR',
        req,
        reason: trimmedReason,
        metadata: { creditNoteIndex, invoiceId, invoiceIndex: invoice.index, taxRate, taxAmount, netAmount, taxBreakdown },
      });

      if (session) {
        await session.commitTransaction();
      }

      return res.status(201).json({
        message: 'Credit note issued successfully',
        creditNote,
        balanceInfo,
        invoice: updatedInvoice,
      });
    } catch (innerErr) {
      if (session) {
        await session.abortTransaction();
      }
      throw innerErr;
    } finally {
      if (session) {
        session.endSession();
      }
    }
  } catch (error) {
    console.error('issueCreditNote error:', error);
    return res.status(500).json({ message: 'Error issuing credit note', error: error.message });
  }
};

const getPaymentsByInvoiceId = async (req, res) => {
  const { invoiceId } = req.params;
  try {
    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    const payments = await Payment.find({ invoiceId }).sort({ createdAt: -1 });
    const balanceInfo = await calculateInvoiceBalance(invoice, payments);

    return res.status(200).json({
      message: 'Payments retrieved successfully',
      payments,
      balanceInfo,
    });
  } catch (error) {
    console.error('getPaymentsByInvoiceId error:', error);
    return res.status(500).json({ message: 'Error retrieving payments', error: error.message });
  }
};

const getCreditNotesByInvoiceId = async (req, res) => {
  const { invoiceId } = req.params;
  try {
    const creditNotes = await Payment.find({ invoiceId, type: 'credit_note' }).sort({ createdAt: -1 });
    return res.status(200).json({
      message: 'Credit notes retrieved successfully',
      creditNotes,
    });
  } catch (error) {
    console.error('getCreditNotesByInvoiceId error:', error);
    return res.status(500).json({ message: 'Error retrieving credit notes', error: error.message });
  }
};

const getAllPayments = async (req, res) => {
  try {
    const payments = await Payment.find().populate('invoiceId', 'index total paid payment').sort({ createdAt: -1 });
    return res.status(200).json({ message: 'All payments retrieved successfully', payments });
  } catch (error) {
    console.error('getAllPayments error:', error);
    return res.status(500).json({ message: 'Error retrieving all payments', error: error.message });
  }
};

const getFinancialAuditLogs = async (req, res) => {
  try {
    const { entityType, entityId, limit = 50 } = req.query;
    const filter = {};
    if (entityType) filter.entityType = entityType;
    if (entityId) filter.entityId = entityId;

    const logs = await FinancialAuditLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(Number(limit));

    return res.status(200).json({ message: 'Financial audit logs retrieved', logs });
  } catch (error) {
    console.error('getFinancialAuditLogs error:', error);
    return res.status(500).json({ message: 'Error retrieving audit logs', error: error.message });
  }
};

function escapeLedgerHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function renderLedgerHtmlToPdfBuffer(htmlContent) {
  const puppeteer = require('puppeteer-core');
  const chromium = require('@sparticuz/chromium');
  const fs = require('fs');
  const isLocal = process.env.NODE_ENV === 'development' || process.platform === 'win32';

  const resolveChromePath = () => {
    const candidates = [
      process.env.CHROME_BIN,
      process.env.CHROME_PATH,
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe` : null,
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    ].filter(Boolean);
    return candidates.find((p) => fs.existsSync(p)) || 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
  };

  let browser;
  try {
    const launchOptions = isLocal
      ? { executablePath: resolveChromePath(), headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] }
      : { args: chromium.args, defaultViewport: chromium.defaultViewport, executablePath: await chromium.executablePath(), headless: chromium.headless };

    browser = await puppeteer.launch(launchOptions);
    const page = await browser.newPage();
    await page.setContent(htmlContent, { waitUntil: 'networkidle0' });
    const pdfData = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '16mm', right: '16mm', bottom: '16mm', left: '16mm' },
    });
    return Buffer.from(pdfData);
  } finally {
    if (browser) await browser.close();
  }
}

async function buildLedgerDocumentPdfAndContext(paymentId) {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    return { errorStatus: 400, errorMessage: 'Invalid ledger record ID.' };
  }
  const payment = await Payment.findById(paymentId).lean();
  if (!payment) {
    return { errorStatus: 404, errorMessage: 'Ledger record not found.' };
  }
  if (!['credit_note', 'reversal'].includes(payment.type)) {
    return { errorStatus: 400, errorMessage: 'PDF/Email is only supported for Credit Notes and Payment Reversals.' };
  }

  const invoice = await Invoice.findById(payment.invoiceId).populate('customer').lean();
  if (!invoice) {
    return { errorStatus: 404, errorMessage: 'Associated invoice not found.' };
  }

  const CompanyDetails = require('../models/companyModel');
  const AppSettings = require('../models/appSettingModel');
  const { APPROVED_COMPANY_DETAILS, formatCustomerAddress } = require('../utils/statutoryInvoice');
  const { formatDutchDate, isDutchCustomer } = require('../utils/dutchLocaleUtil');

  const companyDoc = (await CompanyDetails.findOne().lean()) || {};
  const company = {
    ...APPROVED_COMPANY_DETAILS,
    ...companyDoc,
    kvkNumber: companyDoc.kvkNumber || companyDoc.companyRegNumber || APPROVED_COMPANY_DETAILS.kvkNumber,
    btwNumber: companyDoc.btwNumber || companyDoc.companyVatNumber || companyDoc.companyTaxNumber || APPROVED_COMPANY_DETAILS.btwNumber,
    iban: companyDoc.iban || APPROVED_COMPANY_DETAILS.iban,
    bic: companyDoc.bic || APPROVED_COMPANY_DETAILS.bic,
  };
  const appSettings = (await AppSettings.findOne().lean()) || {};
  const sym = appSettings.currencySymbol || '€';
  const currency = appSettings.currency || 'EUR';
  const dec = appSettings.currencyDecimals !== undefined ? appSettings.currencyDecimals : 2;
  const fmtNeg = (n) => `-${formatCurrencyForPdf(Math.abs(Number(n) || 0), { symbol: sym, decimals: dec, currency })}`;

  const customer = invoice.customer || {};
  const customerName = `${customer.firstName || ''} ${customer.lastName || ''}`.trim() || customer.companyName || 'Customer';
  const customerAddress = formatCustomerAddress(customer.address);
  const isNl = isDutchCustomer(customer);
  const isCreditNote = payment.type === 'credit_note';

  const documentNumber = isCreditNote
    ? (payment.creditNoteIndex || `CN-${String(payment._id).slice(-6).toUpperCase()}`)
    : (payment.reversalIndex || `REV-${String(payment._id).slice(-6).toUpperCase()}`);
  const documentDate = formatDutchDate(payment.date || payment.createdAt || new Date());
  const absAmount = Math.abs(Number(payment.amount) || 0);
  const netAmount = payment.netAmount !== undefined ? Math.abs(Number(payment.netAmount)) : absAmount;
  const taxAmount = payment.taxAmount !== undefined ? Math.abs(Number(payment.taxAmount)) : 0;
  const taxRate = payment.taxRate !== undefined ? Number(payment.taxRate) : 0;
  const creditTaxBreakdown = isCreditNote && Array.isArray(payment.taxBreakdown) && payment.taxBreakdown.length > 0
    ? payment.taxBreakdown
    : null;
  const reasonText = payment.reversalReason || payment.description || (isCreditNote ? 'Credit Note adjustment' : 'Payment reversal');

  const title = isCreditNote
    ? (isNl ? 'Creditnota' : 'Credit Note')
    : (isNl ? 'Storneringsbevestiging' : 'Payment Reversal Notice');
  const accentColor = isCreditNote ? '#7c3aed' : '#e11d48';

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>${escapeLedgerHtml(title)} ${escapeLedgerHtml(documentNumber)}</title></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; margin: 0; padding: 0;">
  <div style="border-top: 6px solid ${accentColor}; padding: 24px 0;">
    <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #e2e8f0; padding-bottom: 18px; margin-bottom: 22px;">
      <div>
        <h1 style="margin: 0 0 6px 0; font-size: 24px; color: ${accentColor};">${escapeLedgerHtml(title)}</h1>
        <div style="font-size: 13px; color: #475569;"><strong>${isNl ? 'Documentnr.' : 'Document #'}:</strong> ${escapeLedgerHtml(documentNumber)}</div>
        <div style="font-size: 13px; color: #475569;"><strong>${isNl ? 'Datum' : 'Date'}:</strong> ${escapeLedgerHtml(documentDate)}</div>
        <div style="font-size: 13px; color: #475569;"><strong>${isNl ? 'Factuurreferentie' : 'Original Invoice #'}:</strong> ${escapeLedgerHtml(invoice.index || invoice._id)}</div>
      </div>
      <div style="text-align: right; font-size: 12px; color: #475569; line-height: 1.5;">
        <div style="font-size: 15px; font-weight: 700; color: #0f172a;">${escapeLedgerHtml(company.companyName)}</div>
        <div>${escapeLedgerHtml(company.companyAddress || '')}</div>
        <div>${escapeLedgerHtml(company.companyEmail || '')} ${company.companyPhone ? '• ' + escapeLedgerHtml(company.companyPhone) : ''}</div>
        <div>KvK: ${escapeLedgerHtml(company.kvkNumber)} • BTW: ${escapeLedgerHtml(company.btwNumber)}</div>
        <div>IBAN: ${escapeLedgerHtml(company.iban)}</div>
      </div>
    </div>

    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin-bottom: 22px; font-size: 13px;">
      <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; font-weight: 700; margin-bottom: 4px;">${isNl ? 'Klantgegevens' : 'Customer Details'}</div>
      <div style="font-weight: 700; color: #0f172a;">${escapeLedgerHtml(customerName)}</div>
      ${customer.companyName ? `<div>${escapeLedgerHtml(customer.companyName)}</div>` : ''}
      ${customerAddress ? `<div>${escapeLedgerHtml(customerAddress)}</div>` : ''}
      ${customer.email ? `<div>${escapeLedgerHtml(customer.email)}</div>` : ''}
    </div>

    <table style="width: 100%; border-collapse: collapse; margin-bottom: 22px; font-size: 13px;">
      <thead>
        <tr style="background: #f1f5f9; border-bottom: 2px solid #cbd5e1;">
          <th style="padding: 10px 12px; text-align: left;">${isNl ? 'Omschrijving' : 'Description / Reason'}</th>
          <th style="padding: 10px 12px; text-align: right;">${isNl ? 'BTW %' : 'VAT %'}</th>
          <th style="padding: 10px 12px; text-align: right;">${isNl ? 'Bedrag' : 'Amount'}</th>
        </tr>
      </thead>
      <tbody>
        ${creditTaxBreakdown ? creditTaxBreakdown.map((tier) => `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 12px;">${escapeLedgerHtml(reasonText)} (${escapeLedgerHtml(tier.rateLabel || `${tier.rate}% BTW`)})</td>
          <td style="padding: 12px; text-align: right;">${Number(tier.rate || 0)}%</td>
          <td style="padding: 12px; text-align: right; font-weight: 700; color: ${accentColor};">${fmtNeg(tier.grossAmount)}</td>
        </tr>`).join('') : `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 12px;">${escapeLedgerHtml(reasonText)}</td>
          <td style="padding: 12px; text-align: right;">${isCreditNote ? `${taxRate}%` : '—'}</td>
          <td style="padding: 12px; text-align: right; font-weight: 700; color: ${accentColor};">${fmtNeg(absAmount)}</td>
        </tr>`}
      </tbody>
    </table>

    <div style="margin-left: auto; width: 290px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; font-size: 13px;">
      ${isCreditNote ? `
      <div style="display: flex; justify-content: space-between; padding: 3px 0;"><span>${isNl ? 'Subtotaal (excl. BTW)' : 'Net Amount'}:</span><span>${fmtNeg(netAmount)}</span></div>
      ${creditTaxBreakdown ? creditTaxBreakdown.map((tier) => `
      <div style="display: flex; justify-content: space-between; padding: 3px 0;"><span>BTW (${Number(tier.rate || 0)}%):</span><span>${fmtNeg(tier.vatAmount)}</span></div>
      `).join('') : `
      <div style="display: flex; justify-content: space-between; padding: 3px 0;"><span>BTW (${taxRate}%):</span><span>${fmtNeg(taxAmount)}</span></div>
      `}
      ` : ''}
      <div style="display: flex; justify-content: space-between; border-top: 2px solid ${accentColor}; margin-top: 6px; padding-top: 8px; font-weight: 800; font-size: 15px;">
        <span>${isNl ? 'Totaal' : 'Total'}:</span>
        <span style="color: ${accentColor};">${fmtNeg(absAmount)}</span>
      </div>
    </div>

    <p style="margin-top: 28px; font-size: 11px; color: #64748b;">
      ${isNl
        ? `Dit document hoort bij de oorspronkelijke factuur #${escapeLedgerHtml(invoice.index || invoice._id)}. De oorspronkelijke factuur blijft ongewijzigd in de administratie.`
        : `This document references original Invoice #${escapeLedgerHtml(invoice.index || invoice._id)}. The original invoice remains unchanged in the accounting ledger.`}
    </p>
  </div>
</body>
</html>`;

  const pdfBuffer = await renderLedgerHtmlToPdfBuffer(html);
  const filename = `${isCreditNote ? 'CreditNote' : 'Reversal'}_${documentNumber.replace(/[\/\\]/g, '_')}.pdf`;

  return {
    payment,
    invoice,
    company,
    customer,
    isCreditNote,
    documentNumber,
    documentDate,
    absAmount,
    reasonText,
    filename,
    pdfBuffer,
  };
}

const downloadLedgerDocumentPdf = async (req, res) => {
  try {
    const { paymentId } = req.params;
    const ctx = await buildLedgerDocumentPdfAndContext(paymentId);
    if (ctx.errorStatus) {
      return res.status(ctx.errorStatus).json({ message: ctx.errorMessage });
    }
    const pdfBuffer = Buffer.isBuffer(ctx.pdfBuffer) ? ctx.pdfBuffer : Buffer.from(ctx.pdfBuffer);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${ctx.filename}"`,
      'Content-Length': pdfBuffer.length,
    });
    return res.end(pdfBuffer);
  } catch (error) {
    console.error('downloadLedgerDocumentPdf error:', error);
    return res.status(500).json({ message: 'Failed to generate PDF', error: error.message });
  }
};

const sendLedgerDocumentEmail = async (req, res) => {
  try {
    const { paymentId } = req.params;
    const ctx = await buildLedgerDocumentPdfAndContext(paymentId);
    if (ctx.errorStatus) {
      return res.status(ctx.errorStatus).json({ message: ctx.errorMessage });
    }
    const recipient = (req.body?.recipient || ctx.customer?.email || '').trim();
    if (!recipient) {
      return res.status(400).json({ message: 'Customer email address is missing.' });
    }

    const { dispatchOutboxEmail, EMAIL_EVENTS } = require('../utils/emailOutboxService');
    const eventType = ctx.isCreditNote ? EMAIL_EVENTS.CREDIT_NOTE_ISSUED : EMAIL_EVENTS.PAYMENT_REVERSED;
    const result = await dispatchOutboxEmail({
      eventType,
      recipient,
      context: {
        company: ctx.company,
        customer: ctx.customer,
        invoice: ctx.invoice,
        extraData: {
          documentNumber: ctx.documentNumber,
          documentDate: ctx.documentDate,
          amount: formatFixedDecimals(ctx.absAmount, 2),
          reason: ctx.reasonText,
        },
      },
      attachments: [
        {
          filename: ctx.filename,
          content: ctx.pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    });

    if (!result?.success) {
      return res.status(result?.statusCode || 500).json({ message: result?.message || 'Failed to send email' });
    }

    return res.status(200).json({
      success: true,
      message: `${ctx.isCreditNote ? 'Credit Note' : 'Payment Reversal'} #${ctx.documentNumber} emailed to ${recipient}.`,
      emailId: result.emailId,
    });
  } catch (error) {
    console.error('sendLedgerDocumentEmail error:', error);
    return res.status(500).json({ message: 'Failed to send email', error: error.message });
  }
};

module.exports = {
  recordPayment,
  reversePayment,
  issueCreditNote,
  getPaymentsByInvoiceId,
  getCreditNotesByInvoiceId,
  getAllPayments,
  getFinancialAuditLogs,
  downloadLedgerDocumentPdf,
  sendLedgerDocumentEmail,
  calculateProRataCreditTaxBreakdown,
};
