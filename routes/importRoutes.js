const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddlerware');
const Customer = require('../models/customer');
const Lead = require('../models/lead');
const Quote = require('../models/finance');
const JobSchedule = require('../models/jobSchedule');

router.use(authMiddleware);

const SCHEMAS = {
  customers: {
    headers: [
      'firstName',
      'lastName',
      'email',
      'mobile',
      'customerType',
      'companyName',
      'vatNumber',
      'street',
      'houseNumber',
      'postcode',
      'city',
      'country',
    ],
    sample: [
      'Jan',
      'de Vries',
      'jan.devries@example.nl',
      '+31612345678',
      'Private',
      '',
      '',
      'Damrak',
      '10',
      '1012LH',
      'Amsterdam',
      'Netherlands',
    ],
  },
  leads: {
    headers: ['firstName', 'lastName', 'email', 'mobile', 'source', 'status', 'notes'],
    sample: ['Piet', 'Bakker', 'piet@example.nl', '+31687654321', 'Website', 'New', '3-bedroom move'],
  },
  quotes: {
    headers: ['customerEmail', 'title', 'status', 'total', 'vatRate', 'notes'],
    sample: ['jan.devries@example.nl', 'Amsterdam Move Quote', 'Draft', '1250', '21', 'Imported open quote'],
  },
  jobs: {
    headers: ['customerEmail', 'date', 'status', 'loadAddress', 'unloadAddress', 'notes'],
    sample: [
      'jan.devries@example.nl',
      '2026-09-15',
      'PENDING',
      'Damrak 10, Amsterdam',
      'Coolsingel 5, Rotterdam',
      'Imported open job',
    ],
  },
  storage: {
    headers: ['customerEmail', 'storageCode', 'storageType', 'storageStatus', 'monthlyRate', 'notes'],
    sample: ['jan.devries@example.nl', 'BOX-101', 'Container', 'Active', '145', 'Imported storage contract'],
  },
};

router.get('/sample/:entity', (req, res) => {
  const cfg = SCHEMAS[req.params.entity];
  if (!cfg) {
    return res.status(400).json({ message: 'Unsupported import entity' });
  }
  const csv = `${cfg.headers.join(',')}\n${cfg.sample.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')}\n`;
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="sample-${req.params.entity}.csv"`);
  return res.status(200).send(csv);
});

const escCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

router.get('/export/:entity', async (req, res) => {
  const { entity } = req.params;
  const cfg = SCHEMAS[entity];
  if (!cfg) {
    return res.status(400).json({ message: 'Unsupported export entity' });
  }
  try {
    let dataRows = [];
    if (entity === 'customers') {
      const list = await Customer.find({ isDeleted: { $ne: true } }).populate('address').lean();
      dataRows = list.map((c) => {
        const addr = Array.isArray(c.address) ? c.address[0] : c.address;
        return [
          c.firstName,
          c.lastName,
          c.email,
          c.mobile || c.contact || '',
          c.typeOfCustomer || c.customerType || '',
          c.companyName || '',
          c.vatNumber || '',
          addr?.street || '',
          addr?.houseNumber || '',
          addr?.postcode || addr?.postalCode || '',
          addr?.city || '',
          addr?.country || '',
        ];
      });
    } else if (entity === 'leads') {
      const list = await Lead.find({ isDeleted: { $ne: true } }).lean();
      dataRows = list.map((l) => [
        l.firstName,
        l.lastName,
        l.email,
        l.contact || l.mobile || '',
        l.source || l.findUs || '',
        l.status,
        l.notes,
      ]);
    } else if (entity === 'quotes') {
      const list = await Quote.find({ isDeleted: { $ne: true } }).populate('customer', 'email').lean();
      dataRows = list.map((q) => [
        q.customer?.email || '',
        q.title || '',
        q.Status || 'Draft',
        q.total || 0,
        q.vatRate || 21,
        q.notes || '',
      ]);
    } else if (entity === 'jobs') {
      const list = await JobSchedule.find({ isDeleted: { $ne: true } }).populate('customer', 'email').lean();
      dataRows = list.map((j) => [
        j.customer?.email || '',
        j.date ? new Date(j.date).toISOString().slice(0, 10) : '',
        j.status || 'PENDING',
        typeof j.load === 'string' ? j.load : j.load?.address || '',
        typeof j.unload === 'string' ? j.unload : j.unload?.address || '',
        j.fieldOperations?.colliNotes || '',
      ]);
    } else if (entity === 'storage') {
      const Storage = require('../models/Storage');
      const list = await Storage.find({ isDeleted: { $ne: true } }).populate('customer', 'email').lean();
      dataRows = list.map((s) => [
        s.customer?.email || '',
        s.storageCode || '',
        s.storageType || 'Container',
        s.storageStatus || 'Active',
        s.monthlyRate || 0,
        s.notes || '',
      ]);
    }

    const lines = [cfg.headers.join(','), ...dataRows.map((row) => row.map(escCsv).join(','))];
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="export-${entity}.csv"`);
    return res.status(200).send(lines.join('\n') + '\n');
  } catch (err) {
    return res.status(500).json({ message: 'Failed to export CSV', error: err.message });
  }
});

router.post('/:entity/batch', async (req, res) => {
  const { entity } = req.params;
  const { rows = [], dryRun = true, startRowIndex = 2 } = req.body;
  const cfg = SCHEMAS[entity];
  if (!cfg) {
    return res.status(400).json({ message: 'Unsupported import entity' });
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ message: 'No rows provided in batch' });
  }

  let wouldImport = 0;
  let imported = 0;
  let duplicates = 0;
  const errors = [];

  for (let i = 0; i < rows.length; i++) {
    const rowNum = startRowIndex + i;
    const r = rows[i] || {};
    try {
      if (entity === 'customers') {
        if (!r.firstName || (!r.email && !r.mobile)) {
          errors.push({ row: rowNum, reason: 'Missing firstName or email/mobile' });
          continue;
        }
        const existing = r.email ? await Customer.findOne({ email: String(r.email).trim().toLowerCase() }).lean() : null;
        if (existing) {
          duplicates++;
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await Customer.create({
            firstName: String(r.firstName).trim(),
            lastName: String(r.lastName || '').trim(),
            email: r.email ? String(r.email).trim().toLowerCase() : undefined,
            mobile: String(r.mobile || '').trim(),
            contact: String(r.mobile || '').trim(),
            typeOfCustomer: r.customerType || 'Individual',
            companyName: r.companyName || '',
            vatNumber: r.vatNumber || '',
          });
          imported++;
        }
      } else if (entity === 'leads') {
        if (!r.firstName || (!r.email && !r.mobile)) {
          errors.push({ row: rowNum, reason: 'Missing firstName or email/mobile' });
          continue;
        }
        const existing = r.email ? await Lead.findOne({ email: String(r.email).trim().toLowerCase() }).lean() : null;
        if (existing) {
          duplicates++;
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await Lead.create({
            firstName: String(r.firstName).trim(),
            lastName: String(r.lastName || '').trim(),
            email: r.email ? String(r.email).trim().toLowerCase() : undefined,
            contact: String(r.mobile || '').trim(),
            source: r.source || 'Import',
            findUs: r.source || 'Import',
            status: r.status || 'New',
            notes: r.notes || '',
          });
          imported++;
        }
      } else if (entity === 'quotes') {
        if (!r.customerEmail) {
          errors.push({ row: rowNum, reason: 'Missing customerEmail' });
          continue;
        }
        const cust = await Customer.findOne({ email: String(r.customerEmail).trim().toLowerCase() }).lean();
        if (!cust) {
          errors.push({ row: rowNum, reason: `Customer not found: ${r.customerEmail}` });
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await Quote.create({
            customer: cust._id,
            title: r.title || 'Imported Quote',
            Status: r.status || 'Draft',
            total: Number(r.total) || 0,
            notes: r.notes || '',
          });
          imported++;
        }
      } else if (entity === 'jobs') {
        if (!r.customerEmail || !r.date) {
          errors.push({ row: rowNum, reason: 'Missing customerEmail or date' });
          continue;
        }
        const cust = await Customer.findOne({ email: String(r.customerEmail).trim().toLowerCase() }).lean();
        if (!cust) {
          errors.push({ row: rowNum, reason: `Customer not found: ${r.customerEmail}` });
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await JobSchedule.create({
            customer: cust._id,
            date: new Date(r.date),
            status: r.status || 'PENDING',
            load: r.loadAddress || '',
            unload: r.unloadAddress || '',
          });
          imported++;
        }
      } else if (entity === 'storage') {
        if (!r.customerEmail || !r.storageCode) {
          errors.push({ row: rowNum, reason: 'Missing customerEmail or storageCode' });
          continue;
        }
        const cust = await Customer.findOne({ email: String(r.customerEmail).trim().toLowerCase() }).lean();
        if (!cust) {
          errors.push({ row: rowNum, reason: `Customer not found: ${r.customerEmail}` });
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          const Storage = require('../models/Storage');
          await Storage.create({
            customer: cust._id,
            storageCode: String(r.storageCode).trim(),
            storageType: r.storageType || 'Container',
            storageStatus: r.storageStatus || 'Active',
            monthlyRate: Number(r.monthlyRate) || 0,
            notes: r.notes || '',
          });
          imported++;
        }
      }
    } catch (err) {
      errors.push({ row: rowNum, reason: err.message });
    }
  }

  return res.status(200).json({
    dryRun: Boolean(dryRun),
    totalInBatch: rows.length,
    wouldImport,
    imported,
    duplicates,
    errors,
  });
});

module.exports = router;
