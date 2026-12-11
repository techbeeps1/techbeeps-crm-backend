const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddlerware');
const reportsController = require('../controllers/reportsController');

router.get('/summary', authMiddleware, reportsController.getReportsSummary);

module.exports = router;
