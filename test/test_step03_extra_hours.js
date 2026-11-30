const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep03ExtraHoursTests() {
  console.log('================================================================');
  console.log('🚀 TASK 03: STEP 3 - EXTRA HOURS (DISASSEMBLY, ASSEMBLY, PACKING)');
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

  // TEST 1: Preset A Furniture Extra Hours (2 std items: dem 2, mon 2)
  // Standard item: dem=15m, mon=15m
  // Total = 2*15 + 2*15 = 60 min = 1.0 hour
  console.log('--- Subtest 1: Preset A Furniture Extra Hours ---');
  const resA = pricingEngine.calculateExtraHours(pricingEngine.PRESETS.A, defaults);
  record(
    'Preset A furniture assembly/disassembly',
    resA.disassemblyMinutes === 30 && resA.assemblyMinutes === 30 && resA.extraHours === 1.0,
    `Dem=${resA.disassemblyMinutes}m, Mon=${resA.assemblyMinutes}m, Total=${resA.extraHours}h`
  );

  // TEST 2: Multiple Complex Furniture Items (Bed + Wardrobe)
  // Bed: dem 20m, mon 25m -> 1 piece = 45m
  // Wardrobe: dem 30m, mon 45m -> 1 piece = 75m
  // Total = 120m = 2.0 hours
  console.log('\n--- Subtest 2: Complex Furniture Items (Bed & Wardrobe) ---');
  const complexJob = {
    meubels: [
      { id: 'bed', dem: 1, mon: 1 },
      { id: 'kast', dem: 1, mon: 1 },
    ],
  };
  const resComplex = pricingEngine.calculateExtraHours(complexJob, defaults);
  record(
    '1 Bed + 1 Wardrobe disassembly & assembly',
    resComplex.disassemblyMinutes === 50 && resComplex.assemblyMinutes === 70 && resComplex.extraHours === 2.0,
    `Dem=${resComplex.disassemblyMinutes}m, Mon=${resComplex.assemblyMinutes}m, Total=${resComplex.extraHours}h`
  );

  // TEST 3: Box Packing & Unpacking Minutes
  // 30 boxes packing @ 6 min = 180 min
  // 24 boxes unpacking @ 5 min = 120 min
  // Total = 300 min = 5.0 hours
  console.log('\n--- Subtest 3: Box Packing and Unpacking Minutes ---');
  const boxesJob = { inpak: 30, uitpak: 24 };
  const resBoxes = pricingEngine.calculateExtraHours(boxesJob, defaults);
  record(
    '30 packing boxes + 24 unpacking boxes',
    resBoxes.packingMinutes === 180 && resBoxes.unpackingMinutes === 120 && resBoxes.extraHours === 5.0,
    `Pack=${resBoxes.packingMinutes}m, Unpack=${resBoxes.unpackingMinutes}m, Total=${resBoxes.extraHours}h`
  );

  // TEST 4: Combined Furniture + Box Packing
  console.log('\n--- Subtest 4: Combined Furniture & Packing ---');
  const combinedJob = {
    meubels: [{ id: 'std', dem: 2, mon: 2 }], // 60 min = 1.0h
    inpak: 20,                               // 20 * 6 = 120 min = 2.0h
    uitpak: 12,                              // 12 * 5 = 60 min = 1.0h
  };
  const resCombined = pricingEngine.calculateExtraHours(combinedJob, defaults);
  // Total = 60 + 120 + 60 = 240 min = 4.0 hours
  record(
    'Combined items + packing total',
    resCombined.totalMinutes === 240 && resCombined.extraHours === 4.0,
    `TotalMinutes=${resCombined.totalMinutes}m, ExtraHours=${resCombined.extraHours}h`
  );

  // TEST 5: Zero Hardcoding - Dynamic Packing Settings
  console.log('\n--- Subtest 5: Zero Hardcoding - Dynamic Packing Rates from Settings ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  customSettings.extra.inpak_min = 10; // 10 min per box
  customSettings.extra.uitpak_min = 8; // 8 min per box
  const resCustom = pricingEngine.calculateExtraHours({ inpak: 12, uitpak: 10 }, customSettings);
  // Total = 12*10 + 10*8 = 120 + 80 = 200 min = 3.333h
  record(
    'Custom packing settings (10m pack, 8m unpack)',
    resCustom.packingMinutes === 120 && resCustom.unpackingMinutes === 80 && Math.abs(resCustom.extraHours - 3.333) < 0.01,
    `TotalMinutes=${resCustom.totalMinutes}m, ExtraHours=${resCustom.extraHours}h`
  );

  // TEST 6: Engine Integration & Canonical Preset A Verification
  console.log('\n--- Subtest 6: Engine Integration & Canonical Preset A Verification ---');
  const calcA = pricingEngine.calc(defaults, pricingEngine.PRESETS.A);
  record(
    'Preset A overall pricing consistency with extra hours',
    calcA.vastShow === 805 && Math.abs(calcA.kost - 522.09) < 0.05,
    `FixedPrice=EUR ${calcA.vastShow}, Cost=EUR ${calcA.kost.toFixed(2)}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 3 EXTRA HOURS TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep03ExtraHoursTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
