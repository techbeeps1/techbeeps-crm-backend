const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep02LoadingUnloadingTests() {
  console.log('================================================================');
  console.log('🚀 TASK 02: STEP 2 - LOADING & UNLOADING HOURS UNIT TESTS');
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

  // TEST 1: Base Address Factors (Ground Floor: 1.0)
  console.log('--- Subtest 1: Base Ground Floor Address Factor ---');
  const baseFactor = pricingEngine.adresFactor({}, defaults);
  record('Base ground floor factor', baseFactor === 1.0, `Factor=${baseFactor}`);

  // TEST 2: Stairs Surcharge (10% per floor)
  console.log('\n--- Subtest 2: Stairs Factor (10% per floor) ---');
  const stairs1 = pricingEngine.adresFactor({ trap: 1 }, defaults);
  const stairs2 = pricingEngine.adresFactor({ trap: 2 }, defaults);
  const stairs3 = pricingEngine.adresFactor({ trap: 3 }, defaults);
  record('1st floor stairs (+10%)', stairs1 === 1.10, `Factor=${stairs1}`);
  record('2nd floor stairs (+20%)', stairs2 === 1.20, `Factor=${stairs2}`);
  record('3rd floor stairs (+30%)', stairs3 === 1.30, `Factor=${stairs3}`);

  // TEST 3: Elevator Factor (Inpandig Lift: +5%)
  console.log('\n--- Subtest 3: Elevator Factor (+5%) ---');
  const liftFactor = pricingEngine.adresFactor({ lift: 'inpandig' }, defaults);
  record('Inpandig lift factor', liftFactor === 1.05, `Factor=${liftFactor}`);

  // TEST 4: Walking Distance Threshold (>20m -> +10%)
  console.log('\n--- Subtest 4: Walking Distance Threshold ---');
  const walkUnder = pricingEngine.adresFactor({ loop: 15 }, defaults);
  const walkThreshold = pricingEngine.adresFactor({ loop: 20 }, defaults);
  const walkOver = pricingEngine.adresFactor({ loop: 35 }, defaults);
  record('Walking 15m (<= 20m threshold: no surcharge)', walkUnder === 1.0, `Factor=${walkUnder}`);
  record('Walking 20m (at threshold: no surcharge)', walkThreshold === 1.0, `Factor=${walkThreshold}`);
  record('Walking 35m (> 20m threshold: +10%)', Math.abs(walkOver - 1.10) < 1e-6, `Factor=${walkOver}`);

  // TEST 5: Preset A Loading & Unloading Hours
  // Preset A: 12 m³, Loading: ground (1.0), Unloading: inpandig (1.05)
  // Average factor = (1.0 + 1.05) / 2 = 1.025
  // Hours = 12 / 1.2 * 1.025 = 10.25 man-hours
  console.log('\n--- Subtest 5: Preset A Loading & Unloading Hours ---');
  const resA = pricingEngine.calculateLoadingUnloadingHours(pricingEngine.PRESETS.A, defaults);
  record(
    'Preset A address factors and hours',
    resA.factorLoading === 1.0 && resA.factorUnloading === 1.05 && resA.averageFactor === 1.025 && resA.workingHours === 10.25,
    `LoadingFactor=${resA.factorLoading}, UnloadingFactor=${resA.factorUnloading}, Avg=${resA.averageFactor}, WorkingHours=${resA.workingHours}h`
  );

  // TEST 6: Extra Stops Volume Distribution
  // Total 30 m³. Extra stop unloads 5 m³ with 3rd floor stairs (factor 1.30)
  // Main loading: 30 m³ @ 1.0 -> 30
  // Extra stop: 5 m³ @ 1.30 -> 6.5
  // Main unloading: 25 m³ @ 1.05 -> 26.25
  // Loading side = 30, Unloading side = 6.5 + 26.25 = 32.75
  // Total weighted = (30 + 32.75) / 2 = 31.375
  // Hours = 31.375 / 1.2 = 26.1458h
  console.log('\n--- Subtest 6: Extra Stops Volume & Factor Distribution ---');
  const jobWithStop = {
    m3: 30,
    laad: { trap: 0 },
    los: { lift: 'inpandig' },
    stops: [
      { naam: 'Extra Stop', soort: 'los', m3: 5, trap: 3 }
    ]
  };
  const resStop = pricingEngine.calculateLoadingUnloadingHours(jobWithStop, defaults);
  record(
    'Extra stop calculation with 5 m³ unloaded at 3rd floor',
    resStop.mainLoadingVolume === 30 && resStop.mainUnloadingVolume === 25 && Math.abs(resStop.workingHours - 26.146) < 0.01,
    `MainLoad=${resStop.mainLoadingVolume} m³, MainUnload=${resStop.mainUnloadingVolume} m³, Hours=${resStop.workingHours}h`
  );

  // TEST 7: Zero Hardcoding - Dynamic Productivity Setting
  console.log('\n--- Subtest 7: Zero Hardcoding - Dynamic Productivity Setting ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  customSettings.prod.m3_per_manuur = 1.5; // Faster productivity 1.5 m³/h
  const resProd = pricingEngine.calculateLoadingUnloadingHours({ m3: 15, laad: {}, los: {} }, customSettings);
  // Expected: 15 / 1.5 * 1.0 = 10.0h
  record('Custom productivity (1.5 m³/man-hour)', resProd.workingHours === 10.0, `15 m³ @ 1.5 m³/h = ${resProd.workingHours}h`);

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 2 LOADING & UNLOADING TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep02LoadingUnloadingTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
