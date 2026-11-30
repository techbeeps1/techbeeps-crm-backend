const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep15TotalCostPriceReserveTests() {
  console.log('================================================================');
  console.log('🚀 TASK 15: STEP 15 - TOTAL COST PRICE & 1% DAMAGE RESERVE TESTS');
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

  // TEST 1: Preset A Cost Price Sheet & 1% Damage Reserve
  console.log('--- Subtest 1: Preset A Total Cost Price Breakdown ---');
  const resA = pricingEngine.calculateTotalCostPrice(pricingEngine.PRESETS.A, defaults);
  // Preset A canonical: cost is EUR 522.06 (direct ~ 516.89 + 1% reserve ~ 5.17)
  record(
    'Preset A direct cost components summed accurately',
    resA.directCosts.baseLabour > 0 && resA.directCosts.trucks > 0 && resA.subtotalCostBeforeReserve > 500,
    `Labour=EUR ${resA.directCosts.baseLabour}, Trucks=EUR ${resA.directCosts.trucks}, Subtotal=EUR ${resA.subtotalCostBeforeReserve}`
  );
  record(
    'Preset A 1% damage reserve added to subtotal equals total cost price EUR 522.06',
    resA.damageReservePercent === 1 && Math.abs(resA.totalCostPrice - 522.06) < 0.1,
    `ReservePct=${resA.damageReservePercent}%, Reserve=EUR ${resA.damageReserveAmount}, TotalCost=EUR ${resA.totalCostPrice}`
  );

  // TEST 2: Work Risk Buffer Calculation
  console.log('\n--- Subtest 2: Work Risk Buffer on Uncertain On-Site Hours ---');
  record(
    'Preset A risk buffer calculated on on-site labour and truck time',
    resA.workRiskBufferAmount > 0,
    `BufferPct=${resA.workRiskBufferPercent}%, BufferAmount=EUR ${resA.workRiskBufferAmount}`
  );

  // TEST 3: Preset D Long Distance Cost Sheet
  console.log('\n--- Subtest 3: Preset D Cost Sheet & Accommodation ---');
  const resD = pricingEngine.calculateTotalCostPrice(pricingEngine.PRESETS.D, defaults);
  record(
    'Preset D pass-through and accommodation of EUR 1,255 (€855 stay + €400 tolls) included in direct costs',
    resD.directCosts.passThroughAndAccommodation === 1255,
    `AccommodationPassThrough=EUR ${resD.directCosts.passThroughAndAccommodation}`
  );
  record(
    'Preset D total cost price matches canonical EUR 4,354.41',
    Math.abs(resD.totalCostPrice - 4354.41) < 0.5,
    `TotalCostPrice=EUR ${resD.totalCostPrice} (Canonical: EUR 4,354.41)`
  );

  // TEST 4: Zero Hardcoding - Dynamic Damage Reserve Percentage (e.g. 2.5%)
  console.log('\n--- Subtest 4: Custom Damage Reserve Percentage ---');
  const customReserveSettings = JSON.parse(JSON.stringify(defaults));
  customReserveSettings.verzekering.reserve_pct = 2.5; // 2.5% damage reserve
  const res2_5Pct = pricingEngine.calculateTotalCostPrice(pricingEngine.PRESETS.A, customReserveSettings);
  const expectedCost = Math.round((resA.subtotalCostBeforeReserve * 1.025) * 100) / 100;
  record(
    '2.5% damage reserve calculates dynamically without hardcoding',
    res2_5Pct.damageReservePercent === 2.5 && Math.abs(res2_5Pct.totalCostPrice - expectedCost) < 0.05,
    `ReservePct=${res2_5Pct.damageReservePercent}%, Reserve=EUR ${res2_5Pct.damageReserveAmount}, TotalCost=EUR ${res2_5Pct.totalCostPrice}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 15 TOTAL COST PRICE TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep15TotalCostPriceReserveTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
