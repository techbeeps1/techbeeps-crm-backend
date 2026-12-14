const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runTask24Tests() {
  console.log('================================================================');
  console.log('🚀 TASK 24: QUOTE CALCULATION BASIS & MARGIN APPROVAL TESTS');
  console.log('================================================================\n');

  const defaults = pricingEngine.getDefaultSettings();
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

  // TEST 1: Normal Margin Quote (No Approval Required)
  console.log('--- Subtest 1: Standard Preset A Quote Basis & Margin Check ---');
  const resNormal = pricingEngine.evaluateQuoteBasisAndMargin(pricingEngine.PRESETS.A, null, defaults);
  record(
    'calculationBasis snapshot stores engine v3 cost, fixed price and VAT details',
    resNormal.calculationBasis.engineVersion === 3 &&
    resNormal.calculationBasis.fixedPriceShown === 805 &&
    Math.abs(resNormal.calculationBasis.costPriceExclVat - 522.06) < 0.05,
    `Version=${resNormal.calculationBasis.engineVersion}, Fixed=EUR ${resNormal.calculationBasis.fixedPriceShown}, Cost=EUR ${resNormal.calculationBasis.costPriceExclVat}`
  );
  record(
    'Normal margin (~21.5% >= 10%) does not trigger approval',
    resNormal.marginApproval.required === false && resNormal.marginApproval.status === 'NOT_REQUIRED',
    `Required=${resNormal.marginApproval.required}, Margin=${resNormal.marginApproval.achievedMarginPercent}%`
  );

  // TEST 2: Salesman Override Drops Margin < 10% -> Triggers PENDING Approval
  console.log('\n--- Subtest 2: Low Margin Override (< 10%) Triggers Approval ---');
  // Preset A cost is ~522.06. Override ex-VAT selling price to 540 -> margin = (540 - 522.06)/540 = 3.32%
  const resLow = pricingEngine.evaluateQuoteBasisAndMargin(pricingEngine.PRESETS.A, 540, defaults);
  record(
    'Override price EUR 540 triggers marginApproval.required=true and status=PENDING',
    resLow.marginApproval.required === true &&
    resLow.marginApproval.status === 'PENDING' &&
    resLow.marginApproval.achievedMarginPercent < 10,
    `Required=${resLow.marginApproval.required}, Status=${resLow.marginApproval.status}, Margin=${resLow.marginApproval.achievedMarginPercent}%`
  );

  // TEST 3: Custom Threshold Setting (e.g. 25%)
  console.log('\n--- Subtest 3: Dynamic Margin Threshold Setting ---');
  const strictSettings = JSON.parse(JSON.stringify(defaults));
  strictSettings.comm.marge_drempel = 25;
  const resStrict = pricingEngine.evaluateQuoteBasisAndMargin(pricingEngine.PRESETS.A, null, strictSettings);
  record(
    '25% threshold flags Preset A (21.5% margin) for approval without hardcoding',
    resStrict.marginApproval.required === true && resStrict.marginApproval.thresholdPercent === 25,
    `Threshold=${resStrict.marginApproval.thresholdPercent}%, Margin=${resStrict.marginApproval.achievedMarginPercent}%`
  );

  // TEST 4: Settings Min/Max Bounds Rejected With Explanation
  console.log('\n--- Subtest 4: Settings Min/Max Bounds Rejection ---');
  let maxErr = null;
  try {
    const tooHigh = JSON.parse(JSON.stringify(defaults));
    tooHigh.arbeid.loon = 500;
    pricingEngine.validateSettings(tooHigh);
  } catch (e) {
    maxErr = e;
  }
  record(
    'Value above max (arbeid.loon=500, max 100) rejected with clear explanation',
    Boolean(maxErr && maxErr.code === 'SETTINGS_OUT_OF_RANGE' && String(maxErr.message).includes('[10, 100]')),
    `Message="${maxErr?.message}"`
  );

  let minErr = null;
  try {
    const tooLow = JSON.parse(JSON.stringify(defaults));
    tooLow.comm.marge = -5;
    pricingEngine.validateSettings(tooLow);
  } catch (e) {
    minErr = e;
  }
  record(
    'Value below min (comm.marge=-5, min 0) rejected with clear explanation',
    Boolean(minErr && minErr.code === 'SETTINGS_OUT_OF_RANGE' && String(minErr.message).includes('[0, 80]')),
    `Message="${minErr?.message}"`
  );

  const pricingController = require('../controllers/pricingV3Controller');
  let ctrlStatus = 200;
  let ctrlBody = null;
  await pricingController.calculatePrice(
    { body: { job: pricingEngine.PRESETS.A, settingsOverrides: { arbeid: { loon: 999 } } } },
    { status(c) { ctrlStatus = c; return this; }, json(d) { ctrlBody = d; return this; } }
  );
  record(
    'POST /api/pricing-v3/calculate rejects out-of-range settingsOverrides with HTTP 400 and explanation',
    ctrlStatus === 400 && ctrlBody?.error === 'SETTINGS_OUT_OF_RANGE' && String(ctrlBody?.message).includes('[10, 100]'),
    `Status=${ctrlStatus}, Error=${ctrlBody?.error}, Message="${ctrlBody?.message}"`
  );

  // TEST 5: Per-Job / Line Override Without Reason Rejected
  console.log('\n--- Subtest 5: Per-Job Override Reason Enforcement ---');
  const { validateCommercialPayload } = require('../utils/moneyCalculator');
  const financeController = require('../controllers/financeController');

  const noReasonLineVal = validateCommercialPayload({
    items: [{ description: 'Moving Service', quantity: 1, price: 650, btw: '21%', manualOverride: true }],
  });
  record(
    'Line item manualOverride=true without manualReason is rejected',
    noReasonLineVal.valid === false && noReasonLineVal.errors.some((m) => m.toLowerCase().includes('reason')),
    `Error="${noReasonLineVal.errors[0]}"`
  );

  const noReasonJobVal = validateCommercialPayload({
    items: [{ description: 'Moving Service', quantity: 1, price: 650, btw: '21%' }],
    manualOverride: true,
  });
  record(
    'Job-level manualOverride=true without overrideReason is rejected',
    noReasonJobVal.valid === false && noReasonJobVal.errors.some((m) => m.toLowerCase().includes('reason')),
    `Error="${noReasonJobVal.errors[0]}"`
  );

  let quoteBlockStatus = 200;
  let quoteBlockBody = null;
  await financeController.finance(
    {
      body: {
        items: [{ description: 'Custom Offer', quantity: 1, price: 540, btw: '21%', manualOverride: true }],
      },
    },
    { status(c) { quoteBlockStatus = c; return this; }, json(d) { quoteBlockBody = d; return this; } }
  );
  record(
    'POST quote creation with manualOverride=true and no reason returns HTTP 400',
    quoteBlockStatus === 400 && quoteBlockBody?.error === 'VALIDATION_ERROR',
    `Status=${quoteBlockStatus}, Message="${quoteBlockBody?.message}"`
  );

  const validOverrideVal = validateCommercialPayload({
    items: [{ description: 'Moving Service', quantity: 1, price: 650, btw: '21%', manualOverride: true, manualReason: 'Agreed loyalty discount' }],
    manualOverride: true,
    overrideReason: 'Matched competitor offer',
  });
  record(
    'Manual override WITH a reason passes validation',
    validOverrideVal.valid === true,
    `Valid=${validOverrideVal.valid}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} TASK 24 QUOTE BASIS & MARGIN APPROVAL TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runTask24Tests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
