const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep14SurveyCostsTests() {
  console.log('================================================================');
  console.log('🚀 TASK 14: STEP 14 - SURVEY COSTS CALCULATION UNIT TESTS');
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

  // TEST 1: Physical Survey ('fysiek') - 75 min + 25 km @ 50% Conversion
  console.log('--- Subtest 1: Physical Survey Amortization ---');
  // 75 min / 60 * €30.00 = €37.50 labor. 25 km * €0.25 = €6.25 travel. Total = €43.75.
  // Won job amortization @ 50% win rate = €43.75 / 0.50 = €87.50
  const resFysiek = pricingEngine.calculateSurveyCosts({ taxatie: 'fysiek' }, defaults);
  record(
    'Physical survey calculates exact 75 min labor and 25 km mileage',
    resFysiek.surveyMinutes === 75 && resFysiek.mileageKm === 25 && resFysiek.mileageCostPerSurvey === 6.25,
    `Minutes=${resFysiek.surveyMinutes}m, MileageKm=${resFysiek.mileageKm}km, MileageCost=EUR ${resFysiek.mileageCostPerSurvey}`
  );
  record(
    'Physical survey amortized cost per won job equals EUR 87.50 (50% conversion)',
    resFysiek.surveyCostPerWonJob === 87.5,
    `SurveyCostPerWonJob=EUR ${resFysiek.surveyCostPerWonJob} (Expected: EUR 87.50)`
  );

  // TEST 2: Video Survey ('video') - 30 min, 0 km @ 50% Conversion
  console.log('\n--- Subtest 2: Video Survey Amortization ---');
  // 30 min / 60 * €30.00 = €15.00. 0 km. Total = €15.00 / 0.50 = €30.00
  const resVideo = pricingEngine.calculateSurveyCosts({ taxatie: 'video' }, defaults);
  record(
    'Video survey calculates 30 min with zero mileage',
    resVideo.surveyMinutes === 30 && resVideo.mileageKm === 0 && resVideo.mileageCostPerSurvey === 0,
    `Minutes=${resVideo.surveyMinutes}m, MileageKm=${resVideo.mileageKm}km`
  );
  record(
    'Video survey amortized cost per won job equals EUR 30.00',
    resVideo.surveyCostPerWonJob === 30,
    `SurveyCostPerWonJob=EUR ${resVideo.surveyCostPerWonJob} (Expected: EUR 30.00)`
  );

  // TEST 3: No Survey ('geen') -> EUR 0
  console.log('\n--- Subtest 3: No Survey (geen) ---');
  const resGeen = pricingEngine.calculateSurveyCosts({ taxatie: 'geen' }, defaults);
  record(
    'No survey generates EUR 0 survey acquisition cost',
    resGeen.surveyCostPerWonJob === 0,
    `SurveyCost=EUR ${resGeen.surveyCostPerWonJob}`
  );

  // TEST 4: Toggle meerekenen Setting (Do not include survey costs)
  console.log('\n--- Subtest 4: Toggle meerekenen Setting ---');
  const customExcludeSettings = JSON.parse(JSON.stringify(defaults));
  customExcludeSettings.taxatie.meerekenen = false; // Exclude survey costs from quotes
  const resExcluded = pricingEngine.calculateSurveyCosts({ taxatie: 'fysiek' }, customExcludeSettings);
  record(
    'meerekenen=false disables survey cost amortization (EUR 0)',
    resExcluded.isIncluded === false && resExcluded.surveyCostPerWonJob === 0,
    `isIncluded=${resExcluded.isIncluded}, SurveyCost=EUR ${resExcluded.surveyCostPerWonJob}`
  );

  // TEST 5: Zero Hardcoding - Custom Conversion Rate (e.g. 80% Win Rate)
  console.log('\n--- Subtest 5: Custom Conversion Rate ---');
  const customConversionSettings = JSON.parse(JSON.stringify(defaults));
  customConversionSettings.taxatie.conversie_pct = 80; // 80% win rate
  const res80Pct = pricingEngine.calculateSurveyCosts({ taxatie: 'video' }, customConversionSettings);
  // €15.00 / 0.80 = €18.75
  record(
    '80% win rate amortizes video survey to EUR 18.75 per won job',
    res80Pct.conversionRatePercent === 80 && Math.abs(res80Pct.surveyCostPerWonJob - 18.75) < 0.01,
    `Conversion=${res80Pct.conversionRatePercent}%, Amortized=EUR ${res80Pct.surveyCostPerWonJob}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 14 SURVEY COSTS TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep14SurveyCostsTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
