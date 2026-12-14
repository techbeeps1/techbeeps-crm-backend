const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep07DurationDaysOvernightTests() {
  console.log('================================================================');
  console.log('🚀 TASK 07: STEP 7 - DURATION, DAYS & OVERNIGHT STAYS');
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

  // TEST 1: Single-Day Job (Preset A: 12 m³ Studio)
  console.log('--- Subtest 1: Single-Day Local Job (Preset A) ---');
  const resA = pricingEngine.calculateDurationAndDays(pricingEngine.PRESETS.A, defaults);
  record(
    'Preset A fits in 1 day (no overnight)',
    resA.days === 1 && resA.nights === 0 && resA.isOvernight === false && resA.chosenMode === 'nee',
    `Days=${resA.days}, Nights=${resA.nights}, Overnight=${resA.isOvernight}, Mode=${resA.chosenMode}`
  );

  // TEST 2: Multi-Day Local Job (Preset C: 50 m³ Family House)
  // Work > 12h max working day limit -> splits into 2 days without overnight
  console.log('\n--- Subtest 2: Multi-Day Local Job (Preset C: 50 m³ -> 2 Days) ---');
  const resC = pricingEngine.calculateDurationAndDays(pricingEngine.PRESETS.C, defaults);
  record(
    'Preset C splits into 2 days due to 12h workday cap',
    resC.days === 2 && resC.nights === 0 && resC.isOvernight === false,
    `Days=${resC.days}, Nights=${resC.nights}, Elapsed=${resC.elapsedHours}h`
  );

  // TEST 3: Long Trip with Overnight Stays (Preset D: Amsterdam -> London)
  // Driving 14.5h > 9h daily limit -> local return impossible -> chosenMode = 'ja'
  // Days = 3, Nights = 2
  // Hotel = 2 nights * 3 crew * EUR 90 = EUR 540
  // Daily allowance = (2+1) days * 3 crew * EUR 35 = EUR 315
  // Total accommodation = EUR 855
  console.log('\n--- Subtest 3: Long Trip Overnight Stays (Preset D: Amsterdam -> London) ---');
  const resD = pricingEngine.calculateDurationAndDays(pricingEngine.PRESETS.D, defaults);
  record(
    'Preset D requires 3 days and 2 nights with overnight stays',
    resD.days === 3 && resD.nights === 2 && resD.isOvernight === true && resD.chosenMode === 'ja',
    `Days=${resD.days}, Nights=${resD.nights}, Overnight=${resD.isOvernight}`
  );
  record(
    'Preset D accommodation costs: Hotel EUR 540 + Allowance EUR 315 = EUR 855',
    resD.accommodationCost === 855,
    `AccommodationCost=EUR ${resD.accommodationCost} (Expected: EUR 855)`
  );

  // TEST 4: Comparison Logic in calculateDurationAndDays
  console.log('\n--- Subtest 4: Comparison Strategy Availability ---');
  record(
    'Both return-daily and overnight strategy stats returned',
    resD.singleDayReturn && resD.overnightStay && resD.singleDayReturn.feasible === false,
    `SingleDayFeasible=${resD.singleDayReturn.feasible}, OvernightCost=EUR ${resD.overnightStay.costPrice}`
  );

  // TEST 5: Zero Hardcoding - Custom Hotel & Allowance Settings
  console.log('\n--- Subtest 5: Zero Hardcoding - Dynamic Hotel & Allowance Settings ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  customSettings.reis.hotel = 120;         // EUR 120 per night
  customSettings.reis.dagvergoeding = 45;   // EUR 45 per day
  // For Preset D (3 crew, 2 nights, 3 days):
  // Hotel = 2 * 3 * 120 = 720
  // Allowance = 3 * 3 * 45 = 405
  // Total = 1125
  const resCustom = pricingEngine.calculateDurationAndDays(pricingEngine.PRESETS.D, customSettings);
  record(
    'Custom hotel (EUR 120) and allowance (EUR 45) dynamic rates',
    resCustom.accommodationCost === 1125 && resCustom.hotelRate === 120 && resCustom.dailyAllowanceRate === 45,
    `AccommodationCost=EUR ${resCustom.accommodationCost} (Expected: EUR 1125)`
  );

  // TEST 6: Preset D Canonical Price Integrity Check
  console.log('\n--- Subtest 6: Canonical Output Integrity ---');
  const calcD = pricingEngine.calc(defaults, pricingEngine.PRESETS.D);
  record(
    'Preset D canonical fixed price EUR 5,145 matches perfectly',
    calcD.vastShow === 5145 && calcD.dagen === 3 && calcD.nachten === 2,
    `FixedPrice=EUR ${calcD.vastShow}, Days=${calcD.dagen}, Nights=${calcD.nachten}`
  );

  // TEST 7: Returning Every Day with > 9 Hours Driving Warns
  console.log('\n--- Subtest 7: Returning Every Day (> 9h Driving) Warning ---');
  const jobReturnDailyOver9h = {
    ...JSON.parse(JSON.stringify(pricingEngine.PRESETS.A)),
    route_min: 600, // 10 hours > 9h (540 min) max_rijtijd_min
    route_km: 500,
    overnachten: 'nee',
  };
  const calcOver9h = pricingEngine.calc(defaults, jobReturnDailyOver9h);
  const hasMaxDrivingWarn = Array.isArray(calcOver9h.warnings) &&
    calcOver9h.warnings.some((w) => w.includes('600 min') && w.includes('540 min'));
  record(
    'Returning every day (overnachten="nee") with > 9h driving (600 min) warns explicitly',
    calcOver9h.overnacht === false && hasMaxDrivingWarn,
    `Overnight=${calcOver9h.overnacht}, WarningFound=${hasMaxDrivingWarn}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 7 DURATION & DAYS TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep07DurationDaysOvernightTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
