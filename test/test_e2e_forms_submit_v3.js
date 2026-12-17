const dns = require('dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
require('../utils/testEnvironmentGuard').assertSafeTestEnvironment();
const mongoose = require('mongoose');
const assert = require('assert');

const Customer = require('../models/customer');
const JobSchedule = require('../models/jobSchedule');
const Finance = require('../models/finance');
const pricingEngine = require('../services/pricingEngineV3Service');
const valuationMasterController = require('../controllers/Valuation/valuationMasterController');
const financeController = require('../controllers/financeController');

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

async function runE2EFormsSubmitTest() {
  console.log('================================================================');
  console.log('🚀 E2E FORMS SUBMIT CHECK: VALUATION, JOB & QUOTE');
  console.log('================================================================\n');

  await mongoose.connect(process.env.MONGO_URI, {
    retryWrites: true,
    serverSelectionTimeoutMS: 15000,
  });

  const createdCustomerIds = [];
  const createdJobIds = [];
  const createdFinanceIds = [];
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
    // Setup test customer
    const testCustomer = await Customer.create({
      name: 'E2E Test Customer V3',
      email: `e2e.v3.${Date.now()}@example.com`,
      phone: '0612345678',
    });
    createdCustomerIds.push(testCustomer._id);

    // 1. Test Valuation Master Submit WITH pricingJob (Engine v3)
    console.log('--- Subtest 1: Valuation Submit WITH Engine v3 pricingJob ---');
    const valReqV3 = {
      body: {
        customer: testCustomer._id,
        pricingJob: pricingEngine.PRESETS.A,
        job: {
          customer: testCustomer._id,
          relocation_totalVolume: 12,
          status: 'PENDING',
        },
        offer: {
          customer: testCustomer._id,
          btw: '21%',
          items: [
            {
              description: 'Relocation Service (Engine v3)',
              quantity: 1,
              price: 665.29,
              btw: '21%',
            },
          ],
          subTotal: 665.29,
          total: 805,
        },
      },
    };
    const valResV3 = mockRes();
    await valuationMasterController.valuationMaster(valReqV3, valResV3);
    if (valResV3.body?.job?._id) createdJobIds.push(valResV3.body.job._id);
    if (valResV3.body?.finance?._id) createdFinanceIds.push(valResV3.body.finance._id);

    record(
      'Valuation submit with pricingJob succeeds and creates Job + Quote',
      valResV3.statusCode === 200 && valResV3.body?.job?._id && valResV3.body?.finance?._id,
      `Status=${valResV3.statusCode}, Job=${valResV3.body?.job?._id}, Finance=${valResV3.body?.finance?._id}`
    );
    record(
      'Created Quote and Job both store Engine v3 calculationBasis',
      valResV3.body?.finance?.calculationBasis?.fixedPriceShown === 805 &&
      valResV3.body?.job?.calculationBasis?.fixedPriceShown === 805,
      `FinanceBasis=EUR ${valResV3.body?.finance?.calculationBasis?.fixedPriceShown}, JobBasis=EUR ${valResV3.body?.job?.calculationBasis?.fixedPriceShown}`
    );

    // 2. Test Valuation Master Submit WITHOUT pricingJob (Legacy compatibility)
    console.log('\n--- Subtest 2: Valuation Submit WITHOUT pricingJob (Legacy Safe) ---');
    const valReqLegacy = {
      body: {
        customer: testCustomer._id,
        job: {
          customer: testCustomer._id,
          relocation_totalVolume: 15,
          status: 'PENDING',
        },
        offer: {
          customer: testCustomer._id,
          btw: '21%',
          items: [
            {
              description: 'Legacy Relocation Service',
              quantity: 1,
              price: 500,
              btw: '21%',
            },
          ],
          subTotal: 500,
          total: 605,
        },
      },
    };
    const valResLegacy = mockRes();
    await valuationMasterController.valuationMaster(valReqLegacy, valResLegacy);
    if (valResLegacy.body?.job?._id) createdJobIds.push(valResLegacy.body.job._id);
    if (valResLegacy.body?.finance?._id) createdFinanceIds.push(valResLegacy.body.finance._id);

    record(
      'Legacy Valuation submit without pricingJob still succeeds with zero errors',
      valResLegacy.statusCode === 200 && valResLegacy.body?.job?._id && valResLegacy.body?.finance?._id,
      `Status=${valResLegacy.statusCode}, Total=EUR ${valResLegacy.body?.finance?.total}`
    );

    // 3. Test Direct Quote Create & Update (financeController)
    console.log('\n--- Subtest 3: Direct Quote Create & Update with Engine v3 ---');
    const quoteReq = {
      headers: {},
      body: {
        customer: testCustomer._id,
        pricingJob: pricingEngine.PRESETS.A,
        items: [{ description: 'Discounted Quote', quantity: 1, price: 540, btw: '21%' }],
        subTotal: 540,
        total: 653.4,
      },
    };
    const quoteRes = mockRes();
    await financeController.finance(quoteReq, quoteRes);
    if (quoteRes.body?._id) createdFinanceIds.push(quoteRes.body._id);

    record(
      'Direct Quote creation succeeds and flags <10% margin for approval',
      quoteRes.statusCode === 200 &&
      quoteRes.body?._id &&
      quoteRes.body?.marginApproval?.required === true &&
      quoteRes.body?.marginApproval?.status === 'PENDING',
      `Status=${quoteRes.statusCode}, MarginApproval=${quoteRes.body?.marginApproval?.status} (${quoteRes.body?.marginApproval?.achievedMarginPercent}%)`
    );

    // Update Quote to normal price -> marginApproval clears
    const jwt = require('jsonwebtoken');
    const testToken = jwt.sign({ userId: new mongoose.Types.ObjectId(), role: 'Admin' }, process.env.JWT_SECRET);
    const updateReq = {
      params: { id: String(quoteRes.body._id) },
      headers: {},
      header: (name) => (name.toLowerCase() === 'authorization' ? `Bearer ${testToken}` : null),
      body: {
        subTotal: 700,
        total: 847,
      },
    };
    const updateRes = mockRes();
    await financeController.updateInvoice(updateReq, updateRes);
    record(
      'Quote update re-evaluates marginApproval to NOT_REQUIRED when price raised to EUR 700',
      updateRes.statusCode === 200 && updateRes.body?.marginApproval?.status === 'NOT_REQUIRED',
      `Status=${updateRes.statusCode}, MarginApproval=${updateRes.body?.marginApproval?.status} (${updateRes.body?.marginApproval?.achievedMarginPercent}%)`
    );

    console.log('\n================================================================');
    console.log(`🎉 ALL ${passed} E2E FORM SUBMIT TESTS PASSED 100%!`);
    console.log('================================================================\n');
  } finally {
    if (createdFinanceIds.length) await Finance.deleteMany({ _id: { $in: createdFinanceIds } });
    if (createdJobIds.length) await JobSchedule.deleteMany({ _id: { $in: createdJobIds } });
    if (createdCustomerIds.length) await Customer.deleteMany({ _id: { $in: createdCustomerIds } });
    await mongoose.disconnect();
  }
}

runE2EFormsSubmitTest().catch((err) => {
  console.error('E2E Form Submit Test failed:', err);
  process.exit(1);
});
