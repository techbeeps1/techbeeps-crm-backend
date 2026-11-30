const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep08TimeWindowsTests() {
  console.log('================================================================');
  console.log('🚀 TASK 08: STEP 8 - TIME WINDOWS FEASIBILITY & CREW ADVICE');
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

  // TEST 1: Unconstrained Window (Preset A default)
  console.log('--- Subtest 1: Unconstrained Windows (Preset A) ---');
  const resA = pricingEngine.calculateTimeWindows(pricingEngine.PRESETS.A, defaults);
  record('Preset A has no time window constraints', resA.allFeasible === true && resA.windows.length === 0, `WindowsCount=${resA.windows.length}`);

  // TEST 2: Canonical Acceptance - Preset A with Loading Window 09:00-10:00 (1 Hour)
  // Spec Page 14: "Test: A with loading 09:00–10:00 gives a warning (2.8 h needed with a crew of 2, minimum crew 6); the advice picks a crew of 6 for EUR 840."
  console.log('\n--- Subtest 2: Tight Loading Window 09:00-10:00 (1 Hour) ---');
  const jobATight = JSON.parse(JSON.stringify(pricingEngine.PRESETS.A));
  jobATight.venster = {
    laden: { van: '09:00', tot: '10:00' },
    lossen: { van: '', tot: '' },
    dag: { van: '', tot: '' },
  };
  const resTight = pricingEngine.calculateTimeWindows(jobATight, defaults);
  const loadWin = resTight.windows.find(w => w.key === 'laden');
  record(
    'Loading window shortfall detected (1 hour available, 2.75h elapsed with crew of 2)',
    loadWin && loadWin.feasible === false && loadWin.windowHours === 1.0 && loadWin.minimumCrewRecommended === 6,
    `Window=${loadWin.windowHours}h, Needed=${loadWin.crewElapsedHours}h, MinCrew=${loadWin.minimumCrewRecommended}`
  );

  // TEST 3: Warning String Verification in calc()
  console.log('\n--- Subtest 3: Warning Message Generation in calc() ---');
  const calcTight = pricingEngine.calc(defaults, jobATight);
  const winWarning = calcTight.warnings.find(w => w.includes('09:00') && w.includes('at least 6'));
  record(
    'calc() includes exact window warning message with minimum crew 6 recommendation',
    !!winWarning,
    `Warning: "${winWarning}"`
  );

  // TEST 4: Advice Engine Optimization with Tight Window
  console.log('\n--- Subtest 4: Advice Engine Picks Feasible Crew of 6 for EUR 840 ---');
  const adviceTight = pricingEngine.advies(defaults, jobATight);
  record(
    'advies() picks crew of 6 and fixed price EUR 840',
    adviceTight.ploeg === 6 && adviceTight.prijs === 840 && adviceTight.ok === true,
    `AdvisedCrew=${adviceTight.ploeg}, FixedPrice=EUR ${adviceTight.prijs}, Feasible=${adviceTight.ok}`
  );

  // TEST 5: Canonical Acceptance - Preset C with Working Day Window 08:00-14:00 (6 Hours)
  // Spec Page 14: "C with a working day of 08:00–14:00 becomes 3 days: EUR 3,795."
  console.log('\n--- Subtest 5: Working Day Window 08:00-14:00 -> 3 Days, EUR 3,795 ---');
  const jobCDag = JSON.parse(JSON.stringify(pricingEngine.PRESETS.C));
  jobCDag.venster = {
    laden: { van: '', tot: '' },
    lossen: { van: '', tot: '' },
    dag: { van: '08:00', tot: '14:00' },
  };
  const calcCDag = pricingEngine.calc(defaults, jobCDag);
  record(
    'Preset C with 6h workday window becomes 3 days and EUR 3,795 fixed price',
    calcCDag.dagen === 3 && calcCDag.vastShow === 3795,
    `Days=${calcCDag.dagen}, FixedPrice=EUR ${calcCDag.vastShow} (Expected: EUR 3795)`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 8 TIME WINDOWS TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep08TimeWindowsTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
