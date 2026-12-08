const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const authMiddleware = require('../middlewares/authMiddlerware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const { restoreById } = require('../utils/softDeleteUtil');

const Customer = require('../models/customer');
const Lead = require('../models/lead');
const Finance = require('../models/finance');
const Invoice = require('../models/invoice');
const Task = require('../models/taskModel');
const Storage = require('../models/Resources/storageModel');

const ENTITY_CONFIG = {
  customers: {
    model: Customer,
    label: 'Customer',
    select: 'customerIndex firstName lastName companyName email deletedAt',
    formatTitle: (doc) =>
      `${doc.customerIndex ? `#${doc.customerIndex} ` : ''}${`${doc.firstName || ''} ${doc.lastName || ''}`.trim() || doc.companyName || doc.email || doc._id}`,
  },
  leads: {
    model: Lead,
    label: 'Lead',
    select: 'leadIndex firstName lastName email status deletedAt',
    formatTitle: (doc) =>
      `${doc.leadIndex ? `#${doc.leadIndex} ` : ''}${`${doc.firstName || ''} ${doc.lastName || ''}`.trim() || doc.email || doc._id}`,
  },
  quotes: {
    model: Finance,
    label: 'Quotation',
    select: 'index Status total deletedAt',
    formatTitle: (doc) => `Quotation #${doc.index || doc._id} (${doc.Status || 'Draft'})`,
  },
  invoices: {
    model: Invoice,
    label: 'Invoice',
    select: 'index Status total deletedAt',
    formatTitle: (doc) => `Invoice #${doc.index || 'Draft'} (${doc.Status || 'Draft'})`,
  },
  tasks: {
    model: Task,
    label: 'Task',
    select: 'summary status scheduledFor deletedAt',
    formatTitle: (doc) => doc.summary || `Task ${doc._id}`,
  },
  storage: {
    model: Storage,
    label: 'Storage Unit',
    select: 'storageCode storageType storageStatus deletedAt',
    formatTitle: (doc) => `${doc.storageCode || doc._id} (${doc.storageType || 'Storage'})`,
  },
};

router.use(authMiddleware, roleMiddleware('Admin'));

router.get('/', async (req, res) => {
  try {
    const requested = String(req.query.entity || 'all').toLowerCase();
    const entitiesToFetch =
      requested === 'all'
        ? Object.keys(ENTITY_CONFIG)
        : ENTITY_CONFIG[requested]
        ? [requested]
        : [];

    if (entitiesToFetch.length === 0) {
      return res.status(400).json({ success: false, message: 'Invalid entity type' });
    }

    const results = [];
    await Promise.all(
      entitiesToFetch.map(async (key) => {
        const cfg = ENTITY_CONFIG[key];
        const docs = await cfg.model
          .find({ isDeleted: true })
          .select(cfg.select)
          .sort({ deletedAt: -1 })
          .limit(100)
          .lean();

        docs.forEach((doc) => {
          results.push({
            _id: doc._id,
            entity: key,
            entityLabel: cfg.label,
            title: cfg.formatTitle(doc),
            deletedAt: doc.deletedAt,
          });
        });
      })
    );

    results.sort((a, b) => new Date(b.deletedAt || 0).getTime() - new Date(a.deletedAt || 0).getTime());

    return res.json({ success: true, items: results });
  } catch (error) {
    console.error('Trash list error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load deleted records' });
  }
});

router.post('/restore/:entity/:id', async (req, res) => {
  try {
    const { entity, id } = req.params;
    const cfg = ENTITY_CONFIG[String(entity || '').toLowerCase()];
    if (!cfg) {
      return res.status(400).json({ success: false, message: 'Unsupported entity type' });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid record ID' });
    }

    const restored = await restoreById(cfg.model, id);
    if (!restored) {
      return res.status(404).json({ success: false, message: `${cfg.label} not found` });
    }

    return res.json({
      success: true,
      message: `${cfg.label} restored successfully`,
      item: restored,
    });
  } catch (error) {
    console.error('Restore error:', error);
    return res.status(500).json({ success: false, message: 'Failed to restore record' });
  }
});

module.exports = router;
