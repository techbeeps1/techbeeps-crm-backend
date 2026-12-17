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

router.use(authMiddleware);
router.use(requireFinanceAccess);

router.post('/record-payment', roleMiddleware(['Admin', 'Finance']), recordPayment);
router.post('/payment/reverse/:paymentId', roleMiddleware(['Admin', 'Finance']), reversePayment);
router.post('/reverse-payment/:paymentId', roleMiddleware(['Admin', 'Finance']), reversePayment);
router.post('/credit-note', roleMiddleware(['Admin', 'Finance']), issueCreditNote);
router.post('/issue-credit-note', roleMiddleware(['Admin', 'Finance']), issueCreditNote);
router.get('/credit-notes/:invoiceId', getCreditNotesByInvoiceId);
router.get('/credit-note/:paymentId/pdf', downloadLedgerDocumentPdf);
router.post('/credit-note/:paymentId/send', roleMiddleware(['Admin', 'Finance']), sendLedgerDocumentEmail);
router.get('/reversal/:paymentId/pdf', downloadLedgerDocumentPdf);
router.post('/reversal/:paymentId/send', roleMiddleware(['Admin', 'Finance']), sendLedgerDocumentEmail);
router.get('/payments/:invoiceId', getPaymentsByInvoiceId);
router.get('/payments', getAllPayments);
router.get('/financial-audit-log', roleMiddleware(['Admin', 'Finance']), getFinancialAuditLogs);

module.exports = router;
