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
      'customerIndex',
      'customerType',
      'salutation',
      'firstName',
      'lastName',
      'gender',
      'email',
      'mobile',
      'contact',
      'companyName',
      'kvkNumber',
      'vatNumber',
      'status',
      'taal',
      'findUs',
      'street',
      'houseNumber',
      'postcode',
      'city',
      'country',
    ],
    sample: [
      '',
      'Private',
      'Dhr.',
      'Jan',
      'de Vries',
      'Male',
      'jan.devries@example.nl',
      '+31612345678',
      '',
      '',
      '',
      '',
      'Active',
      'Dutch',
      'Website',
      'Damrak',
      '10',
      '1012LH',
      'Amsterdam',
      'Netherlands',
    ],
  },
  leads: {
    headers: [
      'customerType',
      'companyName',
      'kvkNumber',
      'vatNumber',
      'firstName',
      'lastName',
      'gender',
      'email',
      'mobile',
      'postalCode',
      'houseNumber',
      'city',
      'source',
      'language',
      'status',
      'notes',
    ],
    sample: [
      'Individual',
      '',
      '',
      '',
      'Piet',
      'Bakker',
      'Male',
      'piet@example.nl',
      '+31687654321',
      '1012JS',
      '1A',
      'Amsterdam',
      'Website',
      'Dutch',
      'New',
      '3-bedroom move',
    ],
  },
  quotes: {
    headers: [
      'quoteIndex',
      'customerEmail',
      'reference',
      'status',
      'subTotal',
      'discount',
      'total',
      'btw',
      'vat',
      'date',
      'expireDate',
      'payment',
      'paid',
      'notes',
    ],
    sample: [
      '',
      'jan.devries@example.nl',
      'Amsterdam Move Quote',
      'Draft',
      '1000',
      '0',
      '1210',
      'Including VAT',
      '21',
      '2026-09-01',
      '2026-09-30',
      'Unpaid',
      '0',
      'Imported open quote',
    ],
  },
  jobs: {
    headers: [
      'jobIndex',
      'customerEmail',
      'date',
      'status',
      'packageName',
      'priceAgree',
      'loadStreet',
      'loadHouseNumber',
      'loadPostcode',
      'loadCity',
      'loadCountry',
      'loadFloor',
      'hasElevator',
      'unloadStreet',
      'unloadHouseNumber',
      'unloadPostcode',
      'unloadCity',
      'unloadCountry',
      'unloadFloor',
      'unloadElevator',
      'colliCount',
      'notes',
    ],
    sample: [
      '',
      'jan.devries@example.nl',
      '2026-09-15',
      'PENDING',
      'Standard',
      '1250',
      'Damrak',
      '10',
      '1012LH',
      'Amsterdam',
      'Netherlands',
      '1',
      'false',
      'Coolsingel',
      '5',
      '3012AA',
      'Rotterdam',
      'Netherlands',
      '2',
      'true',
      '0',
      'Imported open job',
    ],
  },
  storage: {
    headers: [
      'customerEmail',
      'storageCode',
      'storageType',
      'cubicMeter',
      'storageStatus',
      'percentageFill',
      'price',
      'invoicingPeriod',
      'invoicingStartDate',
      'vatPercentage',
      'includingVat',
      'invoiceReference',
      'holderState',
      'notes',
    ],
    sample: [
      'jan.devries@example.nl',
      'BOX-101',
      'Container',
      '10',
      'free',
      '0',
      '145',
      'Monthly',
      '2026-09-01',
      '21',
      'true',
      '',
      'ready',
      'Imported storage contract',
    ],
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
          c.customerIndex ?? '',
          c.typeOfCustomer || c.customerType || '',
          c.salutation || '',
          c.firstName || '',
          c.lastName || '',
          c.gender || '',
          c.email || '',
          c.mobile || '',
          c.contact || '',
          c.companyName || '',
          c.kvkNumber || '',
          c.vatNumber || '',
          c.status || 'Active',
          c.taal || '',
          c.findUs || '',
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
        l.typeOfCustomer || 'Individual',
        l.companyName || '',
        l.kvkNumber || '',
        l.vatNumber || '',
        l.firstName || '',
        l.lastName || '',
        l.gender || '',
        l.email || '',
        l.contact || l.mobile || '',
        l.postalCode || '',
        l.houseNumber || '',
        l.city || '',
        l.source || l.findUs || '',
        l.language || '',
        l.status || 'New',
        l.notes || '',
      ]);
    } else if (entity === 'quotes') {
      const list = await Quote.find({ isDeleted: { $ne: true } }).populate('customer', 'email').lean();
      dataRows = list.map((q) => [
        q.index || '',
        q.customer?.email || '',
        q.reference || '',
        q.Status || 'Draft',
        q.subTotal ?? 0,
        q.discount ?? 0,
        q.total ?? 0,
        q.btw || '',
        q.vat || '',
        q.date ? new Date(q.date).toISOString().slice(0, 10) : '',
        q.expire_date ? new Date(q.expire_date).toISOString().slice(0, 10) : '',
        q.payment || 'Unpaid',
        q.paid ?? 0,
        q.note || '',
      ]);
    } else if (entity === 'jobs') {
      const list = await JobSchedule.find({ isDeleted: { $ne: true } })
        .populate('customer', 'email')
        .populate('package', 'name packageName title')
        .lean();
      dataRows = list.map((j) => [
        j.index || '',
        j.customer?.email || '',
        j.date ? new Date(j.date).toISOString().slice(0, 10) : '',
        j.status || 'PENDING',
        j.package?.name || j.package?.packageName || j.package?.title || '',
        j.priceAgree ?? '',
        j.load?.street || '',
        j.load?.houseNumber || '',
        j.load?.postcode || '',
        j.load?.city || '',
        j.load?.country || '',
        j.load?.floor || '',
        j.hasElevator ? 'true' : 'false',
        j.unload?.street || '',
        j.unload?.houseNumber || '',
        j.unload?.postcode || '',
        j.unload?.city || '',
        j.unload?.country || '',
        j.unload?.floor || '',
        j.unloadElevator ? 'true' : 'false',
        j.fieldOperations?.colliCount ?? 0,
        j.fieldOperations?.colliNotes || '',
      ]);
    } else if (entity === 'storage') {
      const Storage = require('../models/Resources/storageModel');
      const list = await Storage.find({ deleted: { $ne: true }, isDeleted: { $ne: true } }).populate('customer', 'email').lean();
      dataRows = list.map((s) => [
        s.customer?.email || '',
        s.storageCode || '',
        s.storageType || 'Container',
        s.cubicMeter ?? 10,
        s.storageStatus || 'free',
        s.percentageFill ?? 0,
        s.price ?? 0,
        s.invoicingPeriod || '',
        s.invoicingStartDate ? new Date(s.invoicingStartDate).toISOString().slice(0, 10) : '',
        s.vatPercentage ?? '',
        s.includingVat || '',
        s.invoiceReference || '',
        s.holderState || 'ready',
        s.notes || '',
      ]);
    }

    const lines = [cfg.headers.join(','), ...dataRows.map((row) => row.map(escCsv).join(','))];
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="export-${entity}.csv"`);
    return res.status(200).send(lines.join('\n') + '\n');
  } catch (err) {
    console.error('CSV export error:', err);
    return res.status(500).json({ message: 'Failed to export CSV' });
  }
});

router.post('/:entity/batch', async (req, res) => {
  const { entity } = req.params;
  const { rows = [], dryRun = true, updateExisting = false, startRowIndex = 2 } = req.body;
  const cfg = SCHEMAS[entity];
  if (!cfg) {
    return res.status(400).json({ message: 'Unsupported import entity' });
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ message: 'No rows provided in batch' });
  }

  let wouldImport = 0;
  let wouldUpdate = 0;
  let imported = 0;
  let updated = 0;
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
        const existing = r.email
          ? await Customer.findOne({ email: String(r.email).trim().toLowerCase() }).lean()
          : r.mobile
            ? await Customer.findOne({ $or: [{ mobile: String(r.mobile).trim() }, { contact: String(r.mobile).trim() }] }).lean()
            : null;
        if (existing) {
          if (updateExisting) {
            if (dryRun) {
              wouldUpdate++;
            } else {
              const patch = {};
              if (r.firstName) patch.firstName = String(r.firstName).trim();
              if (r.lastName) patch.lastName = String(r.lastName).trim();
              if (r.salutation) patch.salutation = r.salutation;
              if (r.gender) patch.gender = r.gender;
              if (r.mobile) patch.mobile = String(r.mobile).trim();
              if (r.contact) patch.contact = String(r.contact).trim();
              if (r.customerType) patch.typeOfCustomer = r.customerType;
              if (r.companyName) patch.companyName = r.companyName;
              if (r.kvkNumber) patch.kvkNumber = r.kvkNumber;
              if (r.vatNumber) patch.vatNumber = r.vatNumber;
              if (r.status) patch.status = r.status;
              if (r.taal) patch.taal = r.taal;
              if (r.findUs) patch.findUs = r.findUs;
              await Customer.findByIdAndUpdate(existing._id, { $set: patch });
              updated++;
            }
          } else {
            duplicates++;
          }
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await Customer.create({
            firstName: String(r.firstName).trim(),
            lastName: String(r.lastName || '').trim(),
            salutation: r.salutation || '',
            gender: r.gender || '',
            email: r.email ? String(r.email).trim().toLowerCase() : undefined,
            mobile: String(r.mobile || '').trim(),
            contact: String(r.contact || r.mobile || '').trim(),
            typeOfCustomer: r.customerType || 'Individual',
            companyName: r.companyName || '',
            kvkNumber: r.kvkNumber || '',
            vatNumber: r.vatNumber || '',
            status: r.status || 'Active',
            taal: r.taal || '',
            findUs: r.findUs || '',
          });
          imported++;
        }
      } else if (entity === 'leads') {
        if (!r.firstName || (!r.email && !r.mobile)) {
          errors.push({ row: rowNum, reason: 'Missing firstName or email/mobile' });
          continue;
        }
        const existing = r.email
          ? await Lead.findOne({ email: String(r.email).trim().toLowerCase() }).lean()
          : r.mobile
            ? await Lead.findOne({ $or: [{ contact: String(r.mobile).trim() }, { mobile: String(r.mobile).trim() }] }).lean()
            : null;
        if (existing) {
          if (updateExisting) {
            if (dryRun) {
              wouldUpdate++;
            } else {
              const patch = {};
              if (r.customerType) patch.typeOfCustomer = r.customerType;
              if (r.companyName) patch.companyName = r.companyName;
              if (r.kvkNumber) patch.kvkNumber = r.kvkNumber;
              if (r.vatNumber) patch.vatNumber = r.vatNumber;
              if (r.firstName) patch.firstName = String(r.firstName).trim();
              if (r.lastName) patch.lastName = String(r.lastName).trim();
              if (r.gender) patch.gender = r.gender;
              if (r.mobile) patch.contact = String(r.mobile).trim();
              if (r.postalCode) patch.postalCode = r.postalCode;
              if (r.houseNumber) patch.houseNumber = r.houseNumber;
              if (r.city) patch.city = r.city;
              if (r.source) {
                patch.source = r.source;
                patch.findUs = r.source;
              }
              if (r.language) patch.language = r.language;
              if (r.status) patch.status = r.status;
              if (r.notes) patch.notes = r.notes;
              await Lead.findByIdAndUpdate(existing._id, { $set: patch });
              updated++;
            }
          } else {
            duplicates++;
          }
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await Lead.create({
            typeOfCustomer: r.customerType || 'Individual',
            companyName: r.companyName || '',
            kvkNumber: r.kvkNumber || '',
            vatNumber: r.vatNumber || '',
            firstName: String(r.firstName).trim(),
            lastName: String(r.lastName || '').trim(),
            gender: r.gender || '',
            email: r.email ? String(r.email).trim().toLowerCase() : undefined,
            contact: String(r.mobile || '').trim(),
            postalCode: r.postalCode || '',
            houseNumber: r.houseNumber || '',
            city: r.city || '',
            source: r.source || 'Import',
            findUs: r.source || 'Import',
            language: r.language || '',
            status: r.status || 'New',
            notes: r.notes || '',
          });
          imported++;
        }
      } else if (entity === 'quotes') {
        if (!r.customerEmail && !(updateExisting && r.quoteIndex)) {
          errors.push({ row: rowNum, reason: 'Missing customerEmail' });
          continue;
        }
        const cust = r.customerEmail
          ? await Customer.findOne({ email: String(r.customerEmail).trim().toLowerCase() }).lean()
          : null;
        if (r.customerEmail && !cust) {
          errors.push({ row: rowNum, reason: `Customer not found: ${r.customerEmail}` });
          continue;
        }
        const existing = r.quoteIndex
          ? await Quote.findOne({ index: r.quoteIndex }).lean()
          : cust
            ? await Quote.findOne({ customer: cust._id, reference: r.reference || 'Imported Quote' }).lean()
            : null;
        if (existing) {
          if (updateExisting) {
            if (dryRun) { wouldUpdate++; }
            else {
              const patch = {};
              if (r.reference) patch.reference = r.reference;
              if (r.status) patch.Status = r.status;
              if (r.subTotal !== undefined && r.subTotal !== '') patch.subTotal = Number(r.subTotal) || 0;
              if (r.discount !== undefined && r.discount !== '') patch.discount = Number(r.discount) || 0;
              if (r.total !== undefined && r.total !== '') patch.total = Number(r.total) || 0;
              if (r.btw) patch.btw = r.btw;
              if (r.vat) patch.vat = r.vat;
              if (r.payment) patch.payment = r.payment;
              if (r.paid !== undefined && r.paid !== '') patch.paid = Number(r.paid) || 0;
              if (r.notes) patch.note = r.notes;
              await Quote.findByIdAndUpdate(existing._id, { $set: patch });
              updated++;
            }
          } else {
            duplicates++;
          }
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await Quote.create({
            customer: cust._id,
            reference: r.reference || 'Imported Quote',
            Status: r.status || 'Draft',
            subTotal: Number(r.subTotal) || 0,
            discount: Number(r.discount) || 0,
            total: Number(r.total) || 0,
            btw: r.btw || 'Including VAT',
            vat: r.vat || '21',
            date: r.date ? new Date(r.date) : new Date(),
            expire_date: r.expireDate ? new Date(r.expireDate) : undefined,
            payment: r.payment || 'Unpaid',
            paid: Number(r.paid) || 0,
            note: r.notes || '',
          });
          imported++;
        }
      } else if (entity === 'jobs') {
        if ((!r.customerEmail && !(updateExisting && r.jobIndex)) || !r.date) {
          errors.push({ row: rowNum, reason: 'Missing customerEmail or date' });
          continue;
        }
        const cust = r.customerEmail
          ? await Customer.findOne({ email: String(r.customerEmail).trim().toLowerCase() }).lean()
          : null;
        if (r.customerEmail && !cust) {
          errors.push({ row: rowNum, reason: `Customer not found: ${r.customerEmail}` });
          continue;
        }
        const jobDate = new Date(r.date);
        const existing = r.jobIndex
          ? await JobSchedule.findOne({ index: r.jobIndex }).lean()
          : cust
            ? await JobSchedule.findOne({ customer: cust._id, date: jobDate }).lean()
            : null;
        if (existing) {
          if (updateExisting) {
            if (dryRun) { wouldUpdate++; }
            else {
              const patch = {};
              if (r.status) patch.status = r.status;
              if (r.priceAgree !== undefined && r.priceAgree !== '') patch.priceAgree = Number(r.priceAgree) || 0;
              if (r.loadStreet || r.loadPostcode || r.loadCity) {
                patch.load = {
                  street: r.loadStreet || '',
                  houseNumber: r.loadHouseNumber || '',
                  postcode: r.loadPostcode || '',
                  city: r.loadCity || '',
                  country: r.loadCountry || 'Netherlands',
                  floor: r.loadFloor || '',
                  hasElevator: r.hasElevator === 'true',
                };
              }
              if (r.unloadStreet || r.unloadPostcode || r.unloadCity) {
                patch.unload = {
                  street: r.unloadStreet || '',
                  houseNumber: r.unloadHouseNumber || '',
                  postcode: r.unloadPostcode || '',
                  city: r.unloadCity || '',
                  country: r.unloadCountry || 'Netherlands',
                  floor: r.unloadFloor || '',
                  hasElevator: r.unloadElevator === 'true',
                };
              }
              if (r.hasElevator !== undefined && r.hasElevator !== '') patch.hasElevator = r.hasElevator === 'true';
              if (r.unloadElevator !== undefined && r.unloadElevator !== '') patch.unloadElevator = r.unloadElevator === 'true';
              if (r.colliCount !== undefined && r.colliCount !== '') patch['fieldOperations.colliCount'] = Number(r.colliCount) || 0;
              if (r.notes) patch['fieldOperations.colliNotes'] = r.notes;
              await JobSchedule.findByIdAndUpdate(existing._id, { $set: patch });
              updated++;
            }
          } else {
            duplicates++;
          }
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await JobSchedule.create({
            customer: cust._id,
            date: new Date(r.date),
            status: r.status || 'PENDING',
            priceAgree: Number(r.priceAgree) || 0,
            hasElevator: r.hasElevator === 'true',
            unloadElevator: r.unloadElevator === 'true',
            load: {
              street: r.loadStreet || '',
              houseNumber: r.loadHouseNumber || '',
              postcode: r.loadPostcode || '',
              city: r.loadCity || '',
              country: r.loadCountry || 'Netherlands',
              floor: r.loadFloor || '',
              hasElevator: r.hasElevator === 'true',
            },
            unload: {
              street: r.unloadStreet || '',
              houseNumber: r.unloadHouseNumber || '',
              postcode: r.unloadPostcode || '',
              city: r.unloadCity || '',
              country: r.unloadCountry || 'Netherlands',
              floor: r.unloadFloor || '',
              hasElevator: r.unloadElevator === 'true',
            },
            fieldOperations: {
              colliCount: Number(r.colliCount) || 0,
              colliNotes: r.notes || '',
            },
          });
          imported++;
        }
      } else if (entity === 'storage') {
        if ((!r.customerEmail && !updateExisting) || !r.storageCode) {
          errors.push({ row: rowNum, reason: 'Missing customerEmail or storageCode' });
          continue;
        }
        const cust = r.customerEmail
          ? await Customer.findOne({ email: String(r.customerEmail).trim().toLowerCase() }).lean()
          : null;
        if (r.customerEmail && !cust) {
          errors.push({ row: rowNum, reason: `Customer not found: ${r.customerEmail}` });
          continue;
        }
        const Storage = require('../models/Resources/storageModel');
        const existing = await Storage.findOne({ storageCode: String(r.storageCode).trim() }).lean();
        if (existing) {
          if (updateExisting) {
            if (dryRun) { wouldUpdate++; }
            else {
              const patch = {};
              if (cust) patch.customer = cust._id;
              if (r.storageType) patch.storageType = r.storageType;
              if (r.cubicMeter !== undefined && r.cubicMeter !== '') patch.cubicMeter = Number(r.cubicMeter) || 10;
              if (r.storageStatus) patch.storageStatus = r.storageStatus;
              if (r.percentageFill !== undefined && r.percentageFill !== '') patch.percentageFill = Number(r.percentageFill) || 0;
              if (r.price !== undefined && r.price !== '') patch.price = Number(r.price) || 0;
              if (r.invoicingPeriod) patch.invoicingPeriod = r.invoicingPeriod;
              if (r.invoicingStartDate) patch.invoicingStartDate = new Date(r.invoicingStartDate);
              if (r.vatPercentage !== undefined && r.vatPercentage !== '') patch.vatPercentage = Number(r.vatPercentage) || 21;
              if (r.includingVat) patch.includingVat = r.includingVat;
              if (r.invoiceReference) patch.invoiceReference = r.invoiceReference;
              if (r.holderState) patch.holderState = r.holderState;
              if (r.notes) patch.notes = r.notes;
              await Storage.findByIdAndUpdate(existing._id, { $set: patch });
              updated++;
            }
          } else {
            duplicates++;
          }
          continue;
        }
        if (dryRun) {
          wouldImport++;
        } else {
          await Storage.create({
            customer: cust._id,
            storageCode: String(r.storageCode).trim(),
            storageType: r.storageType || 'Container',
            cubicMeter: Number(r.cubicMeter) > 0 ? Number(r.cubicMeter) : 10,
            storageStatus: r.storageStatus || 'free',
            percentageFill: Number(r.percentageFill) || 0,
            price: Number(r.price) || 0,
            invoicingPeriod: r.invoicingPeriod || 'Monthly',
            invoicingStartDate: r.invoicingStartDate ? new Date(r.invoicingStartDate) : null,
            vatPercentage: r.vatPercentage !== undefined && r.vatPercentage !== '' ? Number(r.vatPercentage) : 21,
            includingVat: r.includingVat || 'true',
            invoiceReference: r.invoiceReference || '',
            holderState: r.holderState || 'ready',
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
    wouldUpdate,
    imported,
    updated,
    duplicates,
    errors,
  });
});

module.exports = router;
