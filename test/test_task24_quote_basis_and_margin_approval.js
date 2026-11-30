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

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} TASK 24 QUOTE BASIS & MARGIN APPROVAL TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runTask24Tests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
