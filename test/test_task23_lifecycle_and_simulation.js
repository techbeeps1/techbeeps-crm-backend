const dns = require('dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);
const assert = require('assert');
const mongoose = require('mongoose');
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
require('../utils/testEnvironmentGuard').assertSafeTestEnvironment();

const pricingEngine = require('../services/pricingEngineV3Service');
const pricingV3Controller = require('../controllers/pricingV3Controller');
const PricingSettings = require('../models/pricingSettingsModel');

function mockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.body = data;
    return res;
  };
  return res;
}

async function runTask23Tests() {
  console.log('================================================================');
  console.log('🚀 TASK 23: VERSION LIFECYCLE, DEFINITIONS, SIMULATE & DIFF TESTS');
  console.log('================================================================\n');

  const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/crm';
  await mongoose.connect(mongoUri);
  await pricingEngine.seedDefaultSettingsIfEmpty();

  let passed = 0;
  function record(name, condition, message) {
    if (condition) {
      passed++;
      console.log(`  ✓ PASS: ${name} (${message})`);
    } else {
      console.error(`  ✗ FAIL: ${name} (${message})`);
      assert.fail(`${name} failed`);
    }
  }

  try {
    // 1. Definitions endpoint
    console.log('--- Subtest 1: GET /definitions (22 Groups) ---');
    const resDef = mockRes();
    await pricingV3Controller.getDefinitions({}, resDef);
    record(
      'Definitions endpoint returns all 22 pricing setting groups',
      resDef.statusCode === 200 && resDef.body.success === true && resDef.body.count === 22,
      `Status=${resDef.statusCode}, Groups=${resDef.body.count}`
    );

    // 2. Create draft v98 for simulation & diff
    console.log('\n--- Subtest 2: Create Draft Version 98 ---');
    await PricingSettings.deleteOne({ version: 98 });
    const reqCreate = {
      body: {
        version: 98,
        name: 'Draft v98 (Higher Margin 25%)',
        cloneFromVersion: 3,
        settings: pricingEngine.deepMerge(pricingEngine.getDefaultSettings(), { comm: { marge: 25 } }),
        isActive: false,
      },
    };
    const resCreate = mockRes();
    await pricingV3Controller.createVersion(reqCreate, resCreate);
    record(
      'Draft version 98 created successfully',
      resCreate.statusCode === 201 && resCreate.body.success === true,
      `Status=${resCreate.statusCode}`
    );

    // 3. Simulate Version 98 vs Active Version 3
    console.log('\n--- Subtest 3: POST /settings/version/98/simulate ---');
    const reqSim = { params: { version: '98' }, body: {} };
    const resSim = mockRes();
    await pricingV3Controller.simulateVersion(reqSim, resSim);
    const simA = resSim.body.simulations.find(s => s.id === 'preset_A');
    record(
      'Simulate version 98 returns 4 presets with positive price delta for 25% margin',
      resSim.statusCode === 200 && resSim.body.simulations.length === 4 && simA.activeFixedPrice === 805 && simA.draftFixedPrice === 910 && simA.delta === 105,
      `PresetA: Active=EUR ${simA.activeFixedPrice}, Draft=EUR ${simA.draftFixedPrice}, Delta=+EUR ${simA.delta}`
    );

    // 4. Diff Version 3 vs Version 98
    console.log('\n--- Subtest 4: GET /settings/diff/3/98 ---');
    const reqDiff = { params: { versionA: '3', versionB: '98' } };
    const resDiff = mockRes();
    await pricingV3Controller.diffVersions(reqDiff, resDiff);
    const margeDiff = resDiff.body.differences.find(d => d.path === 'comm.marge');
    record(
      'Diff endpoint detects comm.marge change from 15 to 25',
      resDiff.statusCode === 200 && margeDiff && margeDiff.oldValue === 15 && margeDiff.newValue === 25,
      `DiffCount=${resDiff.body.diffCount}, comm.marge: ${margeDiff?.oldValue} -> ${margeDiff?.newValue}`
    );

    console.log('\n================================================================');
    console.log(`🎉 ALL ${passed} TASK 23 LIFECYCLE & SIMULATION TESTS PASSED 100%!`);
    console.log('================================================================\n');
  } finally {
    await PricingSettings.deleteOne({ version: 98 });
    await mongoose.disconnect();
  }
}

runTask23Tests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
