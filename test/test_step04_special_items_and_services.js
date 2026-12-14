const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep04SpecialsAndServicesTests() {
  console.log('================================================================');
  console.log('🚀 TASK 04: STEP 4 - SPECIAL ITEMS, SERVICES & AUTO-HELPERS');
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

  // TEST 1: Upright Piano with Crew of 2 -> Auto Helper Added
  // Piano: 2 man-hours, mat EUR 15, min_ploeg 3. Crew = 2 -> Shortfall = 1
  // Helper hours = 1 * 2h = 2h. Helper cost = 2 * 30 = EUR 60
  console.log('--- Subtest 1: Upright Piano with Auto-Helper (Crew 2, Min Crew 3) ---');
  const jobPiano = {
    ploeg: 2,
    profiel: 'part',
    specials: [{ id: 'piano', n: 1 }],
  };
  const resPiano = pricingEngine.calculateSpecialItemsAndServices(jobPiano, defaults);
  record(
    'Piano special item processing',
    resPiano.totalSpecialHours === 2 && resPiano.minimumCrewRequired === 3 && resPiano.crewShortfall === 1,
    `SpecialHours=${resPiano.totalSpecialHours}h, MinCrew=${resPiano.minimumCrewRequired}, Shortfall=${resPiano.crewShortfall}`
  );
  record(
    'Auto helper calculation (2 hours added)',
    resPiano.helpersCount === 1 && resPiano.helperHours === 2 && resPiano.helperCost === 60,
    `Helpers=${resPiano.helpersCount}, HelperHours=${resPiano.helperHours}h, HelperCost=EUR ${resPiano.helperCost}`
  );

  // TEST 2: Piano with Warn-Only Mode (special_tekort = 'waarschuw')
  console.log('\n--- Subtest 2: Piano with Warn-Only Mode (No Helper Added) ---');
  const warnSettings = JSON.parse(JSON.stringify(defaults));
  warnSettings.ploeg.special_tekort = 'waarschuw';
  const resWarn = pricingEngine.calculateSpecialItemsAndServices(jobPiano, warnSettings);
  record(
    'Warn-only mode does not add helper hours',
    resWarn.isWarnOnly === true && resWarn.helpersCount === 0 && resWarn.helperHours === 0 && resWarn.crewShortfall === 1,
    `WarnOnly=${resWarn.isWarnOnly}, HelperHours=${resWarn.helperHours}h, Shortfall=${resWarn.crewShortfall}`
  );

  // TEST 3: Handyman & Disposal Services
  // Lamp: 20 min = 0.333h, mat 0
  // TV: 45 min = 0.75h, mat 0
  // Waste disposal: 2 m³ * 15 min = 30 min = 0.5h, mat 2 * 35 = EUR 70
  // Total service hours = (20 + 45 + 30) / 60 = 95 / 60 = 1.583h
  console.log('\n--- Subtest 3: Handyman and Waste Disposal Services ---');
  const jobServices = {
    ploeg: 3,
    profiel: 'part',
    diensten: [
      { id: 'lamp', n: 1 },
      { id: 'tv', n: 1 },
      { id: 'afval', n: 2 },
    ],
  };
  const resServices = pricingEngine.calculateSpecialItemsAndServices(jobServices, defaults);
  record(
    'Handyman & disposal services duration and costs',
    resServices.services.length === 3 && Math.abs(resServices.totalServiceHours - 1.583) < 0.01 && resServices.totalServiceCost > 70,
    `ServicesCount=${resServices.services.length}, ServiceHours=${resServices.totalServiceHours}h, Cost=EUR ${resServices.totalServiceCost}`
  );

  // TEST 4: Zero Hardcoding - Dynamic Helper Hours Setting
  console.log('\n--- Subtest 4: Zero Hardcoding - Dynamic Helper Hours Setting ---');
  const customHelperSettings = JSON.parse(JSON.stringify(defaults));
  customHelperSettings.ploeg.hulp_uren = 3.5; // Custom 3.5 hours per helper
  const resCustomHelper = pricingEngine.calculateSpecialItemsAndServices(jobPiano, customHelperSettings);
  record(
    'Custom helper duration (3.5 hours per job)',
    resCustomHelper.helperHours === 3.5 && resCustomHelper.helperCost === 105,
    `HelperHours=${resCustomHelper.helperHours}h, HelperCost=EUR ${resCustomHelper.helperCost}`
  );

  // TEST 5: Canonical Acceptance - Preset A + Piano (Helper Mode vs Warn-Only)
  // Per PDF Page 14 Acceptance criteria:
  // "Test: A (crew of 2) with an upright piano (minimum 3 people) = 1 helper x 2 h, fixed price EUR 1,020.
  //  With warn only: EUR 935 plus a warning."
  console.log('\n--- Subtest 5: Canonical Acceptance Criteria (Preset A + Piano) ---');
  const jobAPiano = JSON.parse(JSON.stringify(pricingEngine.PRESETS.A));
  jobAPiano.specials = [{ id: 'piano', n: 1 }];

  // 5a. Helper mode (default)
  const calcWithHelper = pricingEngine.calc(defaults, jobAPiano);
  record(
    'Preset A + Piano (helper mode) gives exact EUR 1,020',
    calcWithHelper.vastShow === 1020,
    `FixedPrice=EUR ${calcWithHelper.vastShow} (Expected: EUR 1020)`
  );

  // 5b. Warn-only mode
  const calcWarnOnly = pricingEngine.calc(warnSettings, jobAPiano);
  const hasMinCrewWarning = Array.isArray(calcWarnOnly.warnings) &&
    calcWarnOnly.warnings.some((w) => w.includes('Upright piano') && w.includes('at least 3'));
  record(
    'Preset A + Piano (warn-only mode) gives exact EUR 935 plus minimum crew warning',
    calcWarnOnly.vastShow === 935 && hasMinCrewWarning,
    `FixedPrice=EUR ${calcWarnOnly.vastShow} (Expected: EUR 935), Warning=${hasMinCrewWarning}`
  );

  // 5c. Advice engine recommends crew 3 for EUR 875
  const adviceAPiano = pricingEngine.advies(defaults, jobAPiano);
  record(
    'Advice engine for Preset A + Piano recommends crew 3 for EUR 875',
    adviceAPiano.ploeg === 3 && adviceAPiano.prijs === 875 && adviceAPiano.ok === true,
    `AdvisedCrew=${adviceAPiano.ploeg}, FixedPrice=EUR ${adviceAPiano.prijs}, Feasible=${adviceAPiano.ok}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 4 SPECIALS & SERVICES TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep04SpecialsAndServicesTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
