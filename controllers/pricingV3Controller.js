const mongoose = require('mongoose');
const pricingEngine = require('../services/pricingEngineV3Service');
const PricingSettings = require('../models/pricingSettingsModel');

const { roundToCents } = require('../utils/moneyCalculator');

const round2 = (x) => roundToCents(x);

/**
 * Controller for Pricing Engine v3
 * Provides authoritative calculation, advice, and versioned settings CRUD.
 */

exports.calculatePrice = async (req, res) => {
  try {
    const { job, settingsOverrides } = req.body;
    if (!job || typeof job !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'INVALID_JOB_PAYLOAD',
        message: 'A valid job configuration object is required for pricing calculation.',
      });
    }

    const settings = await pricingEngine.resolveSettingsAsync(settingsOverrides);
    if (settingsOverrides && typeof settingsOverrides === 'object' && Object.keys(settingsOverrides).length > 0) {
      pricingEngine.validateSettings(settings);
    }
    const result = pricingEngine.calc(settings, job);

    return res.status(200).json({
      success: true,
      calculation: {
        fixed_price_shown: round2(result.vastShow),
        fixed_price_excl_vat: round2(result.vastEx),
        hourly_indication_shown: round2(result.uurShow),
        cost_price_excl_vat: round2(result.kost),
        vat_treatment: result.regime,
        vat_rate: result.btw,
        days: result.dagen,
        nights: result.nachten,
        overnight: result.overnacht,
        overtime_hours: round2(result.overU),
        total_labour_hours: round2(result.man),
        crew: result.ploeg,
        truck: result.w?.id,
        trucks: result.nW,
        warnings: result.warnings,
        warnings_count: result.warnings.length,
        time_windows: result.vensters,
        settings_version: result.settingsVersion || 3,
        internal_breakdown: result.internalBreakdown || [],
        amount_sources: result.amountSources || {},
        raw: result,
      },
    });
  } catch (error) {
    if (error.isValidationError || error.name === 'PricingValidationError') {
      return res.status(400).json({
        success: false,
        error: error.code || 'VALIDATION_ERROR',
        message: error.message,
        field: error.field,
        probe: error.probe,
        errors: error.errors || undefined,
      });
    }
    console.error('[PricingEngineV3 Error]:', error);
    return res.status(500).json({
      success: false,
      error: 'PRICING_CALCULATION_ERROR',
      message: error.message || 'An error occurred while calculating pricing v3.',
    });
  }
};

exports.getAdvice = async (req, res) => {
  try {
    const { job, settingsOverrides } = req.body;
    if (!job || typeof job !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'INVALID_JOB_PAYLOAD',
        message: 'A valid job configuration object is required for advice calculation.',
      });
    }

    const settings = await pricingEngine.resolveSettingsAsync(settingsOverrides);
    if (settingsOverrides && typeof settingsOverrides === 'object' && Object.keys(settingsOverrides).length > 0) {
      pricingEngine.validateSettings(settings);
    }
    const result = pricingEngine.advies(settings, job);

    return res.status(200).json({
      success: true,
      advice: {
        truck: result.wagen,
        trucks: result.n,
        crew: result.ploeg,
        days: result.dagen,
        fixed_price_shown: round2(result.prijs),
        feasible: result.ok,
        shortfall: round2(result.tekort),
        hours: round2(result.uren),
        overnight: result.overnacht,
      },
    });
  } catch (error) {
    if (error.isValidationError || error.name === 'PricingValidationError') {
      return res.status(400).json({
        success: false,
        error: error.code || 'VALIDATION_ERROR',
        message: error.message,
        field: error.field,
        probe: error.probe,
        errors: error.errors || undefined,
      });
    }
    console.error('[PricingEngineV3 Advice Error]:', error);
    return res.status(500).json({
      success: false,
      error: 'PRICING_ADVICE_ERROR',
      message: error.message || 'An error occurred while generating pricing advice.',
    });
  }
};

/**
 * GET /api/pricing-v3/settings
 * Returns the currently active pricing settings (from DB if present, fallback to file).
 */
exports.getDefaultSettings = async (req, res) => {
  try {
    let activeDoc = null;
    if (mongoose.connection.readyState === 1) {
      activeDoc = await PricingSettings.findOne({ isActive: true }).sort({ version: -1 }).lean();
    }

    if (activeDoc) {
      return res.status(200).json({
        success: true,
        version: activeDoc.version,
        name: activeDoc.name,
        startDate: activeDoc.startDate,
        isActive: activeDoc.isActive,
        settings: activeDoc.settings,
        auditLog: Array.isArray(activeDoc.auditLog) ? activeDoc.auditLog : [],
      });
    }

    const fileSettings = pricingEngine.getDefaultSettings();
    return res.status(200).json({
      success: true,
      version: 3,
      name: 'Pricing Settings v3 (File Fallback)',
      startDate: new Date('2026-01-01'),
      isActive: true,
      settings: fileSettings,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'SETTINGS_FETCH_ERROR',
      message: error.message || 'Failed to fetch default pricing v3 settings.',
    });
  }
};

/**
 * GET /api/pricing-v3/settings/versions
 * List all pricing settings versions.
 */
exports.listVersions = async (req, res) => {
  try {
    const versions = await PricingSettings.find()
      .select('version name description startDate isActive auditLog createdAt updatedAt')
      .sort({ version: -1 });

    return res.status(200).json({
      success: true,
      count: versions.length,
      versions,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'VERSIONS_LIST_ERROR',
      message: error.message || 'Failed to list pricing versions.',
    });
  }
};

/**
 * GET /api/pricing-v3/settings/version/:version
 * Get a specific version by its version number.
 */
exports.getVersion = async (req, res) => {
  try {
    const versionNum = Number(req.params.version);
    if (isNaN(versionNum)) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_VERSION',
        message: 'Version parameter must be a valid number.',
      });
    }

    const doc = await PricingSettings.findOne({ version: versionNum });
    if (!doc) {
      return res.status(404).json({
        success: false,
        error: 'VERSION_NOT_FOUND',
        message: `Pricing settings version ${versionNum} was not found.`,
      });
    }

    return res.status(200).json({
      success: true,
      version: doc,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'VERSION_FETCH_ERROR',
      message: error.message || 'Failed to retrieve pricing version.',
    });
  }
};

/**
 * POST /api/pricing-v3/settings
 * Create a new versioned pricing settings document.
 */
exports.createVersion = async (req, res) => {
  try {
    const { version, name, description, startDate, isActive, settings, cloneFromVersion } = req.body;

    const vNum = Number(version);
    if (!vNum || isNaN(vNum) || vNum <= 0) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_VERSION_NUMBER',
        message: 'A valid positive version number is required.',
      });
    }

    const existing = await PricingSettings.findOne({ version: vNum });
    if (existing) {
      return res.status(409).json({
        success: false,
        error: 'VERSION_EXISTS',
        message: `Pricing settings version ${vNum} already exists.`,
      });
    }

    let finalSettings = settings;
    if (!finalSettings && cloneFromVersion) {
      const source = await PricingSettings.findOne({ version: Number(cloneFromVersion) });
      if (source && source.settings) {
        finalSettings = source.settings;
      }
    }
    if (!finalSettings) {
      finalSettings = pricingEngine.getDefaultSettings();
    }

    try {
      pricingEngine.validateSettings(finalSettings);
    } catch (valErr) {
      return res.status(400).json({
        success: false,
        error: valErr.code || 'SETTINGS_OUT_OF_RANGE',
        message: valErr.message,
        field: valErr.field,
        errors: valErr.errors || [],
      });
    }

    const actorId = req.user?._id || req.user?.id || null;
    const actorName = req.user?.username || req.user?.email || req.user?.firstName || 'Admin';
    const now = new Date();
    const initialAuditEntries = [
      {
        field: cloneFromVersion ? 'version.cloned' : 'version.created',
        oldValue: cloneFromVersion ? `v${cloneFromVersion}` : null,
        newValue: `v${vNum} (${name || `Pricing Settings v${vNum}`})`,
        changedBy: actorId,
        changedByName: actorName,
        changedAt: now,
      },
    ];

    if (cloneFromVersion && settings && typeof settings === 'object') {
      const sourceDoc = await PricingSettings.findOne({ version: Number(cloneFromVersion) }).lean();
      if (sourceDoc && sourceDoc.settings) {
        const cloneDiffs = collectAuditDiffs(sourceDoc.settings, finalSettings);
        cloneDiffs.forEach((d) => {
          initialAuditEntries.push({
            field: d.field,
            oldValue: d.oldValue,
            newValue: d.newValue,
            changedBy: actorId,
            changedByName: actorName,
            changedAt: now,
          });
        });
      }
    }

    const newDoc = new PricingSettings({
      version: vNum,
      name: name || `Pricing Settings v${vNum}`,
      description: description || '',
      startDate: startDate ? new Date(startDate) : new Date(),
      isActive: isActive !== undefined ? Boolean(isActive) : false,
      settings: finalSettings,
      createdBy: actorId,
      auditLog: initialAuditEntries,
    });

    await newDoc.save();

    return res.status(201).json({
      success: true,
      message: `Pricing settings version ${vNum} created successfully.`,
      version: newDoc,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'VERSION_CREATE_ERROR',
      message: error.message || 'Failed to create pricing settings version.',
    });
  }
};

/**
 * PUT /api/pricing-v3/settings/version/:version
 * Update an existing pricing settings version.
 */
const collectAuditDiffs = (oldObj, newObj, prefix = '') => {
  const diffs = [];
  if (!oldObj || !newObj || typeof oldObj !== 'object' || typeof newObj !== 'object') return diffs;
  const keys = new Set([...Object.keys(oldObj), ...Object.keys(newObj)]);
  for (const key of keys) {
    const pathKey = prefix ? `${prefix}.${key}` : key;
    const prevVal = oldObj[key];
    const nextVal = newObj[key];
    if (
      prevVal &&
      nextVal &&
      typeof prevVal === 'object' &&
      typeof nextVal === 'object' &&
      !Array.isArray(prevVal) &&
      !Array.isArray(nextVal)
    ) {
      diffs.push(...collectAuditDiffs(prevVal, nextVal, pathKey));
    } else if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
      diffs.push({ field: pathKey, oldValue: prevVal, newValue: nextVal });
    }
  }
  return diffs;
};

exports.updateVersion = async (req, res) => {
  try {
    const vNum = Number(req.params.version);
    const { name, description, startDate, isActive, settings } = req.body;

    const doc = await PricingSettings.findOne({ version: vNum });
    if (!doc) {
      return res.status(404).json({
        success: false,
        error: 'VERSION_NOT_FOUND',
        message: `Pricing settings version ${vNum} was not found.`,
      });
    }

    const actorId = req.user?._id || req.user?.id || null;
    const actorName = req.user?.username || req.user?.email || req.user?.firstName || 'Admin';
    const auditEntries = [];

    if (name && name !== doc.name) {
      auditEntries.push({ field: 'name', oldValue: doc.name, newValue: name, changedBy: actorId, changedByName: actorName, changedAt: new Date() });
      doc.name = name;
    }
    if (description !== undefined && description !== doc.description) {
      auditEntries.push({ field: 'description', oldValue: doc.description, newValue: description, changedBy: actorId, changedByName: actorName, changedAt: new Date() });
      doc.description = description;
    }
    if (startDate) {
      const nextDate = new Date(startDate);
      if (doc.startDate?.toISOString() !== nextDate.toISOString()) {
        auditEntries.push({ field: 'startDate', oldValue: doc.startDate, newValue: nextDate, changedBy: actorId, changedByName: actorName, changedAt: new Date() });
      }
      doc.startDate = nextDate;
    }
    if (settings && typeof settings === 'object') {
      const prevSnapshot = JSON.parse(JSON.stringify(doc.settings || {}));
      const merged = pricingEngine.deepMerge(prevSnapshot, settings);
      try {
        pricingEngine.validateSettings(merged);
      } catch (valErr) {
        return res.status(400).json({
          success: false,
          error: valErr.code || 'SETTINGS_OUT_OF_RANGE',
          message: valErr.message,
          field: valErr.field,
          errors: valErr.errors || [],
        });
      }
      const settingDiffs = collectAuditDiffs(prevSnapshot, merged);
      settingDiffs.forEach((d) => {
        auditEntries.push({ field: d.field, oldValue: d.oldValue, newValue: d.newValue, changedBy: actorId, changedByName: actorName, changedAt: new Date() });
      });
      doc.settings = merged;
      doc.markModified('settings');
    }
    if (isActive !== undefined && Boolean(isActive) !== doc.isActive) {
      auditEntries.push({ field: 'isActive', oldValue: doc.isActive, newValue: Boolean(isActive), changedBy: actorId, changedByName: actorName, changedAt: new Date() });
      doc.isActive = Boolean(isActive);
    }
    if (auditEntries.length > 0) {
      doc.auditLog = [...(doc.auditLog || []), ...auditEntries].slice(-2000);
    }
    doc.updatedBy = actorId;

    await doc.save();

    return res.status(200).json({
      success: true,
      message: `Pricing settings version ${vNum} updated successfully.`,
      version: doc,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'VERSION_UPDATE_ERROR',
      message: error.message || 'Failed to update pricing settings version.',
    });
  }
};

/**
 * POST /api/pricing-v3/settings/version/:version/activate
 * Set a specific version as the active version.
 */
exports.activateVersion = async (req, res) => {
  try {
    const vNum = Number(req.params.version);
    const doc = await PricingSettings.findOne({ version: vNum });
    if (!doc) {
      return res.status(404).json({
        success: false,
        error: 'VERSION_NOT_FOUND',
        message: `Pricing settings version ${vNum} was not found.`,
      });
    }

    const actorId = req.user?._id || req.user?.id || null;
    const actorName = req.user?.username || req.user?.email || req.user?.firstName || 'Admin';
    const now = new Date();
    const auditEntries = [];

    if (!doc.isActive) {
      auditEntries.push({
        field: 'isActive',
        oldValue: false,
        newValue: true,
        changedBy: actorId,
        changedByName: actorName,
        changedAt: now,
      });
    }
    if (req.body && req.body.startDate) {
      const nextDate = new Date(req.body.startDate);
      if (doc.startDate?.toISOString() !== nextDate.toISOString()) {
        auditEntries.push({
          field: 'startDate',
          oldValue: doc.startDate || null,
          newValue: nextDate,
          changedBy: actorId,
          changedByName: actorName,
          changedAt: now,
        });
      }
      doc.startDate = nextDate;
    }

    doc.isActive = true;
    if (auditEntries.length > 0) {
      doc.auditLog = [...(doc.auditLog || []), ...auditEntries].slice(-2000);
    }
    doc.updatedBy = actorId;
    await doc.save();

    return res.status(200).json({
      success: true,
      message: `Pricing settings version ${vNum} is now the active pricing version.`,
      version: doc,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'VERSION_ACTIVATE_ERROR',
      message: error.message || 'Failed to activate pricing settings version.',
    });
  }
};

/**
 * GET /api/pricing-v3/definitions
 * Returns structured metadata, labels, units, and bounds for the 22 setting groups.
 */
exports.getDefinitions = async (req, res) => {
  try {
    const definitions = pricingEngine.getSettingsDefinitions();
    return res.status(200).json({
      success: true,
      count: definitions.length,
      definitions,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'DEFINITIONS_FETCH_ERROR',
      message: error.message || 'Failed to fetch pricing definitions.',
    });
  }
};

/**
 * POST /api/pricing-v3/settings/version/:version/simulate
 * Runs a draft pricing version (or overrides) against canonical presets and recent quotes.
 */
exports.simulateVersion = async (req, res) => {
  try {
    const vNum = Number(req.params.version);
    const { settingsOverrides, customJobs } = req.body || {};

    let activeSettings = pricingEngine.getDefaultSettings();
    let draftDoc = null;
    if (mongoose.connection.readyState === 1) {
      const activeDoc = await PricingSettings.findOne({ isActive: true }).sort({ version: -1 }).lean();
      if (activeDoc && activeDoc.settings) {
        activeSettings = pricingEngine.resolveSettings(activeDoc.settings);
      }
      if (!isNaN(vNum)) {
        draftDoc = await PricingSettings.findOne({ version: vNum }).lean();
      }
    }

    if (!isNaN(vNum) && !draftDoc && !settingsOverrides) {
      return res.status(404).json({
        success: false,
        error: 'VERSION_NOT_FOUND',
        message: `Pricing settings version ${vNum} was not found.`,
      });
    }

    const baseDraft = draftDoc && draftDoc.settings ? draftDoc.settings : activeSettings;
    const draftSettings = settingsOverrides
      ? pricingEngine.deepMerge(baseDraft, settingsOverrides)
      : pricingEngine.resolveSettings(baseDraft);
    if (settingsOverrides && typeof settingsOverrides === 'object' && Object.keys(settingsOverrides).length > 0) {
      try {
        pricingEngine.validateSettings(draftSettings);
      } catch (valErr) {
        return res.status(400).json({
          success: false,
          error: valErr.code || 'SETTINGS_OUT_OF_RANGE',
          message: valErr.message,
          field: valErr.field,
          errors: valErr.errors || [],
        });
      }
    }

    const sampleJobs = [
      { id: 'preset_A', label: 'A. Studio (12 m³)', job: pricingEngine.PRESETS.A },
      { id: 'preset_B', label: 'B. 3-Room Apt (30 m³)', job: pricingEngine.PRESETS.B },
      { id: 'preset_C', label: 'C. Family House (50 m³)', job: pricingEngine.PRESETS.C },
      { id: 'preset_D', label: 'D. Amsterdam -> London (25 m³)', job: pricingEngine.PRESETS.D },
    ];

    if (mongoose.connection.readyState === 1) {
      try {
        const Finance = require('../models/finance');
        const recentQuotes = await Finance.find({ 'calculationBasis.job': { $exists: true, $ne: null } })
          .select('_id index calculationBasis.job total')
          .sort({ createdAt: -1 })
          .limit(20)
          .lean();
        recentQuotes.forEach((q) => {
          if (q.calculationBasis && q.calculationBasis.job) {
            sampleJobs.push({
              id: String(q._id),
              label: `Quote ${q.index || String(q._id).slice(-6)} (${q.calculationBasis.job.m3 || '?'} m³)`,
              job: q.calculationBasis.job,
            });
          }
        });
      } catch (qErr) {
        console.warn('[PricingV3 Simulate] Skipping recent quotes query:', qErr.message);
      }
    }

    if (Array.isArray(customJobs)) {
      customJobs.slice(0, 20).forEach((item, idx) => {
        if (item && item.job) {
          sampleJobs.push({
            id: item.id || `quote_${idx + 1}`,
            label: item.label || `Quote #${idx + 1}`,
            job: item.job,
          });
        }
      });
    }

    const simulations = [];
    for (const sample of sampleJobs) {
      try {
        const act = pricingEngine.calc(activeSettings, sample.job);
        const drf = pricingEngine.calc(draftSettings, sample.job);
        const delta = round2(drf.vastShow - act.vastShow);
        const deltaPct = act.vastShow > 0 ? round2((delta / act.vastShow) * 100) : 0;

        simulations.push({
          id: sample.id,
          label: sample.label,
          activeFixedPrice: round2(act.vastShow),
          draftFixedPrice: round2(drf.vastShow),
          delta,
          deltaPercent: deltaPct,
          activeCost: round2(act.kost),
          draftCost: round2(drf.kost),
          activeMarginPercent: round2(act.margeVast * 100),
          draftMarginPercent: round2(drf.margeVast * 100),
        });
      } catch (simItemErr) {
        console.warn(`[PricingV3 Simulate] Skipping sample ${sample.id}:`, simItemErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      version: !isNaN(vNum) ? vNum : 'overrides',
      count: simulations.length,
      simulations,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'SIMULATION_ERROR',
      message: error.message || 'Failed to simulate pricing version.',
    });
  }
};

/**
 * GET /api/pricing-v3/settings/diff/:versionA/:versionB
 * Compares two pricing versions key-by-key.
 */
exports.diffVersions = async (req, res) => {
  try {
    const vA = Number(req.params.versionA);
    const vB = Number(req.params.versionB);
    if (isNaN(vA) || isNaN(vB)) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_VERSION',
        message: 'Both versionA and versionB must be valid numbers.',
      });
    }

    const docA = await PricingSettings.findOne({ version: vA }).lean();
    const docB = await PricingSettings.findOne({ version: vB }).lean();

    if (!docA || !docB) {
      return res.status(404).json({
        success: false,
        error: 'VERSION_NOT_FOUND',
        message: `One or both pricing versions (${vA}, ${vB}) were not found.`,
      });
    }

    const differences = pricingEngine.diffSettings(docA.settings, docB.settings);
    return res.status(200).json({
      success: true,
      versionA: vA,
      versionB: vB,
      diffCount: differences.length,
      differences,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'DIFF_ERROR',
      message: error.message || 'Failed to diff pricing versions.',
    });
  }
};

/**
 * POST /api/pricing-v3/quotes/:id/approve-margin
 * Admin approves or rejects a low-margin (<10%) quote override.
 */
exports.approveQuoteMargin = async (req, res) => {
  try {
    const Finance = require('../models/finance');
    const { decision, notes } = req.body || {};
    const status = decision === 'REJECT' ? 'REJECTED' : 'APPROVED';

    const quote = await Finance.findById(req.params.id);
    if (!quote) {
      return res.status(404).json({
        success: false,
        error: 'QUOTE_NOT_FOUND',
        message: 'Quote not found.',
      });
    }

    quote.marginApproval = quote.marginApproval || {};
    quote.marginApproval.status = status;
    quote.marginApproval.approvedBy = req.user?._id || req.user?.id;
    quote.marginApproval.approvedAt = new Date();
    if (notes) quote.marginApproval.notes = notes;
    quote.markModified('marginApproval');

    await quote.save();

    return res.status(200).json({
      success: true,
      message: `Quote margin ${status.toLowerCase()} successfully.`,
      marginApproval: quote.marginApproval,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'MARGIN_APPROVAL_ERROR',
      message: error.message || 'Failed to process margin approval.',
    });
  }
};
