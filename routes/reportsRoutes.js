const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddlerware');
const reportsController = require('../controllers/reportsController');

const requireReportsAccess = (req, res, next) => {
  const userRole = String(req.user?.role || '').toLowerCase();
  const accessList = Array.isArray(req.user?.access) ? req.user.access : [];
  if (
    ['admin', 'superadmin', 'manager', 'finance'].includes(userRole) ||
    accessList.includes('Finance')
  ) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'Access denied: Reports require Manager or Finance privileges.',
  });
};

router.get('/summary', authMiddleware, requireReportsAccess, reportsController.getReportsSummary);

module.exports = router;
