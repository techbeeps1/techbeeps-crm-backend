const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep01VolumeTests() {
  console.log('================================================================');
  console.log('🚀 TASK 01: STEP 1 - VOLUME CALCULATION (V) UNIT TESTS');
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

  // TEST 1: Direct Volume from Surveyor / AI Scan (Presets A, B, C, D)
  console.log('--- Subtest 1: Direct Surveyor / AI Scan Volume ---');
  const resA = pricingEngine.calculateVolume({ m3: 12 });
  record('Preset A direct volume', resA.volume === 12 && resA.source === 'surveyor_or_ai_scan', `Volume=${resA.volume}`);

  const resB = pricingEngine.calculateVolume({ m3: 30 });
  record('Preset B direct volume', resB.volume === 30, `Volume=${resB.volume}`);

  const resC = pricingEngine.calculateVolume({ m3: 50 });
  record('Preset C direct volume', resC.volume === 50, `Volume=${resC.volume}`);

  const resD = pricingEngine.calculateVolume({ m3: 25 });
  record('Preset D direct volume', resD.volume === 25, `Volume=${resD.volume}`);

  // TEST 2: Volume Calculated from Furniture Items + Boxes
  console.log('\n--- Subtest 2: Volume from Furniture Items + Boxes ---');
  // 1 large wardrobe (say 3.5 m³ each, 2 qty = 7.0 m³), 1 bed (2.0 m³), 40 boxes (40 * 0.1 = 4.0 m³)
  const itemInput = {
    meubels: [
      { id: 'wardrobe', m3: 3.5, n: 2 },
      { id: 'bed', m3: 2.0, n: 1 },
    ],
    inpak: 40,
  };
  const resItems = pricingEngine.calculateVolume(itemInput, defaults);
  // Expected: 7.0 + 2.0 + (40 * 0.1) = 13.0 m³
  record(
    'Itemized Furniture + Boxes volume calculation',
    resItems.volume === 13 && resItems.furnitureVolume === 9 && resItems.boxesVolume === 4,
    `Total=${resItems.volume} m³ (Furniture=${resItems.furnitureVolume} m³, Boxes=${resItems.boxesVolume} m³)`
  );

  // TEST 3: Zero Hardcoding - Custom Box Volume from Settings
  console.log('\n--- Subtest 3: Zero Hardcoding - Dynamic Box Volume from Settings ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  customSettings.extra.doos_m3 = 0.15; // Set custom box volume to 0.15 m³
  const resCustomBox = pricingEngine.calculateVolume({ inpak: 100 }, customSettings);
  // Expected: 100 * 0.15 = 15.0 m³
  record(
    'Custom box volume setting (0.15 m³ per box)',
    resCustomBox.volume === 15 && resCustomBox.boxesVolume === 15 && resCustomBox.boxVolumeRate === 0.15,
    `100 boxes @ 0.15 m³ = ${resCustomBox.volume} m³`
  );

  // TEST 4: Validation Rule N16-01 (Text volume must be rejected)
  console.log('\n--- Subtest 4: Validation Rule N16-01 (Text volume rejected) ---');
  let n16_01_rejected = false;
  let n16_01_code = '';
  try {
    pricingEngine.calculateVolume({ m3: 'abc' });
  } catch (err) {
    n16_01_rejected = true;
    n16_01_code = err.code;
  }
  record('N16-01 Non-numeric text volume', n16_01_rejected && n16_01_code === 'INVALID_VOLUME', `Rejected with code ${n16_01_code}`);

  // TEST 5: Validation Rule N16-05 (Negative volume must be rejected)
  console.log('\n--- Subtest 5: Validation Rule N16-05 (Negative volume rejected) ---');
  let n16_05_rejected = false;
  let n16_05_code = '';
  try {
    pricingEngine.calculateVolume({ m3: -12 });
  } catch (err) {
    n16_05_rejected = true;
    n16_05_code = err.code;
  }
  record('N16-05 Negative volume', n16_05_rejected && n16_05_code === 'INVALID_VOLUME', `Rejected with code ${n16_05_code}`);

  // TEST 6: Engine Integration & Preset A Canonical Result Check
  console.log('\n--- Subtest 6: Engine Integration & Canonical Preset A Verification ---');
  const calcA = pricingEngine.calc(defaults, pricingEngine.PRESETS.A);
  record(
    'Preset A volume & pricing integrity',
    calcA.m3 === 12 && calcA.vastShow === 805 && Math.abs(calcA.kost - 522.09) < 0.05,
    `Volume=${calcA.m3} m³, FixedPrice=EUR ${calcA.vastShow}, Cost=EUR ${calcA.kost.toFixed(2)}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 1 VOLUME TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep01VolumeTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
