const express = require('express');
const router = express.Router();
const {
  recordPayment,
  reversePayment,
  issueCreditNote,
  getPaymentsByInvoiceId,
  getCreditNotesByInvoiceId,
  getAllPayments,
  getFinancialAuditLogs,
  downloadLedgerDocumentPdf,
  sendLedgerDocumentEmail,
} = require('../controllers/paymentController');
const authMiddleware = require('../middlewares/authMiddlerware');
const roleMiddleware = require('../middlewares/roleMiddleware');

// Require Finance module access or Finance/Admin/Superadmin role (Item 10)
const requireFinanceAccess = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ msg: 'Unauthorized' });
  }
  const userRole = String(req.user.role || '').toLowerCase();
  const accessList = Array.isArray(req.user.access) ? req.user.access : [];
  if (
    userRole === 'admin' ||
    userRole === 'superadmin' ||
    userRole === 'finance' ||
    accessList.includes('Finance')
  ) {
    return next();
  }
  return res.status(403).json({ msg: 'Access denied: Finance privileges required' });
};

const financeAuth = [authMiddleware, requireFinanceAccess];

router.post('/record-payment', ...financeAuth, roleMiddleware(['Admin', 'Finance']), recordPayment);
router.post('/payment/reverse/:paymentId', ...financeAuth, roleMiddleware(['Admin', 'Finance']), reversePayment);
router.post('/reverse-payment/:paymentId', ...financeAuth, roleMiddleware(['Admin', 'Finance']), reversePayment);
router.post('/credit-note', ...financeAuth, roleMiddleware(['Admin', 'Finance']), issueCreditNote);
router.post('/issue-credit-note', ...financeAuth, roleMiddleware(['Admin', 'Finance']), issueCreditNote);
router.get('/credit-notes/:invoiceId', ...financeAuth, getCreditNotesByInvoiceId);
router.get('/credit-note/:paymentId/pdf', ...financeAuth, downloadLedgerDocumentPdf);
router.post('/credit-note/:paymentId/send', ...financeAuth, roleMiddleware(['Admin', 'Finance']), sendLedgerDocumentEmail);
router.get('/reversal/:paymentId/pdf', ...financeAuth, downloadLedgerDocumentPdf);
router.post('/reversal/:paymentId/send', ...financeAuth, roleMiddleware(['Admin', 'Finance']), sendLedgerDocumentEmail);
router.get('/payments/:invoiceId', ...financeAuth, getPaymentsByInvoiceId);
router.get('/payments', ...financeAuth, getAllPayments);
router.get('/financial-audit-log', ...financeAuth, roleMiddleware(['Admin', 'Finance']), getFinancialAuditLogs);

module.exports = router;
