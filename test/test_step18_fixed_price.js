const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep18FixedPriceTests() {
  console.log('================================================================');
  console.log('🚀 TASK 18: STEP 18 - FIXED PRICE COMPREHENSIVE FORMULA TESTS');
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

  // TEST 1: Preset A Fixed Price (EUR 805 Canonical)
  console.log('--- Subtest 1: Preset A Canonical Fixed Price (EUR 805) ---');
  const resA = pricingEngine.calculateFixedPrice(pricingEngine.PRESETS.A, defaults);
  record(
    'Preset A customer display fixed price equals exact EUR 805 (incl VAT)',
    resA.customerDisplayPrice === 805 && resA.fixedPriceInclVat === 805,
    `DisplayPrice=EUR ${resA.customerDisplayPrice}, InclVat=EUR ${resA.fixedPriceInclVat}`
  );
  record(
    'Preset A fixed price breakdown contains labour, buffer, components and margin',
    resA.breakdown.labourWithBuffer > 0 && resA.breakdown.components > 0 && resA.marginAchievedPercent > 0,
    `LabourWithBuffer=EUR ${resA.breakdown.labourWithBuffer}, Components=EUR ${resA.breakdown.components}, Margin=${resA.marginAchievedPercent}%`
  );

  // TEST 2: Minimum Price Floor (Configured at €250)
  console.log('\n--- Subtest 2: Minimum Price Floor Enforcement ---');
  const floorSettings = JSON.parse(JSON.stringify(defaults));
  floorSettings.comm.min_prijs = 250;
  const tinyJob = {
    m3: 1,
    ploeg: 1,
    wagen: 'bus',
    wagens: 1,
    route_min: 5,
    route_km: 2,
    laad: { trap: 0 },
    los: { trap: 0 },
    profiel: 'part',
  };
  const resTiny = pricingEngine.calculateFixedPrice(tinyJob, floorSettings);
  record(
    'Small job below EUR 250 floor triggers minPriceApplied=true and floors to EUR 250 minimum',
    resTiny.minPriceApplied === true && resTiny.customerDisplayPrice >= 250,
    `RawEx=EUR ${resTiny.rawFixedPriceExVat}, Display=EUR ${resTiny.customerDisplayPrice}, MinFloorApplied=${resTiny.minPriceApplied}`
  );

  // TEST 3: Commercial Upward Rounding (afronding €5)
  console.log('\n--- Subtest 3: Commercial Upward Rounding ---');
  record(
    'Preset A display price EUR 805 is a multiple of rounding step EUR 5',
    resA.customerDisplayPrice % resA.roundingStep === 0,
    `RoundingStep=EUR ${resA.roundingStep}, FinalPrice=EUR ${resA.customerDisplayPrice}`
  );

  // TEST 4: Business Customer (Ex VAT Display)
  console.log('\n--- Subtest 4: Business Profile (Ex VAT Display) ---');
  const b2bJob = Object.assign({}, pricingEngine.PRESETS.A, { profiel: 'zak' });
  const resB2b = pricingEngine.calculateFixedPrice(b2bJob, defaults);
  record(
    'Business profile displays price ex VAT (isCustomerDisplayInclusive=false)',
    resB2b.isCustomerDisplayInclusive === false && resB2b.customerDisplayPrice === resB2b.fixedPriceExVat,
    `DisplayPrice=EUR ${resB2b.customerDisplayPrice}, ExVat=EUR ${resB2b.fixedPriceExVat}, InclFlag=${resB2b.isCustomerDisplayInclusive}`
  );

  // TEST 5: Preset D Canonical Fixed Price (EUR 5,145 with 0% VAT)
  console.log('\n--- Subtest 5: Preset D Canonical Fixed Price (EUR 5,145) ---');
  const resD = pricingEngine.calculateFixedPrice(pricingEngine.PRESETS.D, defaults);
  record(
    'Preset D canonical fixed price matches exact EUR 5,145 at 0% VAT',
    resD.customerDisplayPrice === 5145 && resD.vatRatePercent === 0,
    `DisplayPrice=EUR ${resD.customerDisplayPrice}, VatRate=${resD.vatRatePercent}%`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 18 FIXED PRICE TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep18FixedPriceTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
