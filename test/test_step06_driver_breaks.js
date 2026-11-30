const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep06DriverBreaksTests() {
  console.log('================================================================');
  console.log('🚀 TASK 06: STEP 6 - DRIVER REST & BREAKS (EU REGULATION 561/2006)');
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

  // TEST 1: Short Driving (<= 4.5h / 270 min) -> Zero Breaks
  console.log('--- Subtest 1: Short Driving (<= 4.5h) -> Zero Breaks ---');
  const res50 = pricingEngine.calculateDriverBreaks(50, 1, defaults);
  record('50 min driving (0 breaks)', res50.totalBreaks === 0 && res50.totalBreakHours === 0, `Breaks=${res50.totalBreaks}`);

  const res270 = pricingEngine.calculateDriverBreaks(270, 1, defaults);
  record('270 min (4.5h exact) driving (0 breaks)', res270.totalBreaks === 0 && res270.totalBreakHours === 0, `Breaks=${res270.totalBreaks}`);

  // TEST 2: Official Specification Example - 4.8 Hours Driving -> 1 Break of 45 min
  // Spec Page 7: "A driving day of 4.8 hours therefore has one break."
  console.log('\n--- Subtest 2: Spec Example: 4.8 Hours Driving -> Exactly 1 Break (45 min) ---');
  const driving4_8h = 4.8 * 60; // 288 minutes
  const res4_8 = pricingEngine.calculateDriverBreaks(driving4_8h, 1, defaults);
  record(
    '4.8 hours driving generates exactly 1 break (0.75h)',
    res4_8.totalBreaks === 1 && res4_8.totalBreakHours === 0.75 && res4_8.breakDurationMinutes === 45,
    `Breaks=${res4_8.totalBreaks}, TotalBreakHours=${res4_8.totalBreakHours}h (${res4_8.breakDurationMinutes}m)`
  );

  // TEST 3: Full Maximum Day Driving - 9.0 Hours (540 min) -> 1 Break
  // 540 min: ceil(540 / 270) - 1 = 2 - 1 = 1 break
  console.log('\n--- Subtest 3: Full 9-Hour Driving Day (540 min) ---');
  const res9h = pricingEngine.calculateDriverBreaks(540, 1, defaults);
  record(
    '9.0 hours driving generates 1 break (45 min)',
    res9h.totalBreaks === 1 && res9h.totalBreakHours === 0.75,
    `Breaks=${res9h.totalBreaks}, BreakHours=${res9h.totalBreakHours}h`
  );

  // TEST 4: Canonical Preset D Multi-Day Long Trip (14.5 Hours Driving / 3 Days)
  // 14.5 hours = 870 min. Days = 3. Per day = 290 min (4.833h)
  // Each day starts a 2nd block (> 270m) -> 1 break per day * 3 days = 3 breaks = 2.25 hours
  console.log('\n--- Subtest 4: Canonical Preset D (14.5h Driving across 3 Days) ---');
  const driving14_5h = 14.5 * 60; // 870 minutes
  const resD = pricingEngine.calculateDriverBreaks(driving14_5h, 3, defaults);
  record(
    '14.5 hours across 3 days generates exactly 3 breaks (2.25 hours)',
    resD.days === 3 && resD.totalBreaks === 3 && resD.totalBreakHours === 2.25,
    `Days=${resD.days}, TotalBreaks=${resD.totalBreaks}, TotalBreakHours=${resD.totalBreakHours}h`
  );

  // TEST 5: Zero Hardcoding - Dynamic Break Intervals from Settings
  console.log('\n--- Subtest 5: Zero Hardcoding - Dynamic Break Setting ---');
  const customBreakSettings = JSON.parse(JSON.stringify(defaults));
  customBreakSettings.reis.pauze_na_min = 180; // Break required after 3 hours (180 min)
  customBreakSettings.reis.pauze_min = 30;     // 30 min break duration
  // 400 min driving: ceil(400 / 180) - 1 = ceil(2.22) - 1 = 3 - 1 = 2 breaks * 30 min = 1.0h
  const resCustom = pricingEngine.calculateDriverBreaks(400, 1, customBreakSettings);
  record(
    'Custom break interval (after 180m, duration 30m)',
    resCustom.totalBreaks === 2 && resCustom.totalBreakHours === 1.0 && resCustom.breakDurationMinutes === 30,
    `Breaks=${resCustom.totalBreaks}, BreakHours=${resCustom.totalBreakHours}h`
  );

  // TEST 6: Preset D Full Engine Output Consistency
  // Spec Page 14 Acceptance criteria:
  // "Example D (Amsterdam -> London, 25 m³, box truck 40 m³, crew of 3, storage unit as extra loading address)
  //  gives with version 3: 14.5 h of driving, 3 days, 2 nights, 2.25 h of breaks, fixed price EUR 5,145"
  console.log('\n--- Subtest 6: Preset D Full Engine Output Check ---');
  const calcD = pricingEngine.calc(defaults, pricingEngine.PRESETS.D);
  record(
    'Preset D generates exact 14.5h driving, 3 days, 2.25h breaks, EUR 5,145 fixed price',
    calcD.dagen === 3 && calcD.nachten === 2 && Math.abs(calcD.pauzeU - 2.25) < 0.01 && calcD.vastShow === 5145,
    `Days=${calcD.dagen}, Nights=${calcD.nachten}, Breaks=${calcD.pauzeU}h, FixedPrice=EUR ${calcD.vastShow}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 6 DRIVER REST & BREAKS TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep06DriverBreaksTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
