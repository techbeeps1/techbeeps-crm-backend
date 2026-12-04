const express = require('express');
const router = express.Router();
const storageController = require('../../controllers/Resources/storageController');
const roleMiddleware = require('../../middlewares/roleMiddleware');

router.post('/storages', storageController.createStorage);
router.get('/storages', storageController.getAllStorages);

// Recurring billing & capacity check endpoints (must precede /storages/:id)
router.get('/storages/pending-billing', roleMiddleware(['Admin', 'Finance', 'Manager']), storageController.getPendingRecurringBilling);
router.post('/storages/process-recurring-billing', roleMiddleware(['Admin', 'Finance', 'Manager']), storageController.processRecurringBilling);
router.get('/storages/capacity-check', storageController.checkCapacityAvailability);

router.get('/storages/:id', storageController.getStorageById);
router.post('/storages/:id', storageController.updateStorage);
router.put('/storages/:id', storageController.loadingUnloading);
router.post('/storages-download', storageController.DownloadInvoicePDF);
router.post('/storages-send', storageController.sendInvoicePDF);
router.delete('/storages/:id', storageController.deleteStorage);

router.put('/empty-storage/:storageId', storageController.emptyStorage);

module.exports = router;
