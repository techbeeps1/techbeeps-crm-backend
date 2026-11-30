const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep12LiftMaterialsBoxTripsTests() {
  console.log('================================================================');
  console.log('🚀 TASK 12: STEP 12 - LIFT, MATERIALS & BOX TRIPS UNIT TESTS');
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

  // TEST 1: External Furniture Lift (Default Mode 'afgeleid' vs Fixed Mode 'vast')
  console.log('--- Subtest 1: External Furniture Lift ---');
  // 1A: Default derived mode (kost €50/h / 0.85 margin = €58.82)
  const liftJob1h = {
    lift_inzet: true,
    lift_uren: 1.0,
    profiel: 'particulier',
  };
  const resLift1h = pricingEngine.calculateLiftMaterialsAndBoxTrips(liftJob1h, defaults);
  record(
    'Furniture lift 1.0 hour in default derived mode sells for EUR 58.82',
    resLift1h.lift.used === true && resLift1h.lift.hours === 1.0 && Math.abs(resLift1h.lift.sellingPrice - 58.82) < 0.01,
    `Hours=${resLift1h.lift.hours}h, SellingPrice=EUR ${resLift1h.lift.sellingPrice}`
  );

  // 1B: Fixed Mode 'vast' (1st hour €139, each extra half-hour €60)
  const fixedLiftSettings = JSON.parse(JSON.stringify(defaults));
  fixedLiftSettings.lift.verkoop_modus = 'vast';
  const resLiftFixed1h = pricingEngine.calculateLiftMaterialsAndBoxTrips(liftJob1h, fixedLiftSettings);
  record(
    'Furniture lift 1.0 hour in fixed mode sells for exact base fee EUR 139',
    resLiftFixed1h.lift.sellingPrice === 139,
    `SellingPrice=EUR ${resLiftFixed1h.lift.sellingPrice}`
  );

  // 1C: 2.5 hours in fixed mode -> 1 hour (€139) + 3 half-hours (€60 each = €180) = EUR 319
  const liftJob2_5h = {
    lift_inzet: true,
    lift_uren: 2.5,
    profiel: 'particulier',
  };
  const resLift2_5h = pricingEngine.calculateLiftMaterialsAndBoxTrips(liftJob2_5h, fixedLiftSettings);
  record(
    'Furniture lift 2.5 hours in fixed mode sells for EUR 319 (EUR 139 + 3 x EUR 60)',
    resLift2_5h.lift.sellingPrice === 319,
    `Hours=${resLift2_5h.lift.hours}h, SellingPrice=EUR ${resLift2_5h.lift.sellingPrice}`
  );
  record(
    'Furniture lift cost price is 2.5h x EUR 50 = EUR 125',
    resLift2_5h.lift.cost === 125,
    `CostPrice=EUR ${resLift2_5h.lift.cost}`
  );

  // TEST 2: Moving Materials (Default 'autolock' + Custom Items)
  console.log('\n--- Subtest 2: Moving Materials Breakdown ---');
  // 2A: Default autolock box (kost €2.50, afgeleid mode with 15% margin)
  const matJob = {
    materiaal: [
      { id: 'autolock', n: 20 }, // 20 x €2.50 = €50 cost, €50 / 0.85 = €58.82 selling
    ],
    profiel: 'particulier',
  };
  const resMat = pricingEngine.calculateLiftMaterialsAndBoxTrips(matJob, defaults);
  record(
    '20 autolock boxes cost EUR 50 and sell for EUR 58.82 in derived mode',
    resMat.materials.totalCost === 50 && Math.abs(resMat.materials.totalSellingPrice - 58.82) < 0.01,
    `Cost=EUR ${resMat.materials.totalCost}, Selling=EUR ${resMat.materials.totalSellingPrice}`
  );

  // 2B: Fixed Mode Custom Materials
  const customMatSettings = JSON.parse(JSON.stringify(defaults));
  customMatSettings.materiaal.push({
    id: 'garderobedoos',
    naam: 'Garderobedoos',
    kost: 7.5,
    verkoop: 12.5,
    verkoop_modus: 'vast',
  });
  const customMatJob = {
    materiaal: [
      { id: 'garderobedoos', n: 4 }, // 4 x €12.50 = €50 selling, 4 x €7.50 = €30 cost
    ],
    profiel: 'particulier',
  };
  const resCustomMat = pricingEngine.calculateLiftMaterialsAndBoxTrips(customMatJob, customMatSettings);
  record(
    '4 wardrobe boxes sell for exact EUR 50 in fixed mode (cost EUR 30)',
    resCustomMat.materials.totalCost === 30 && resCustomMat.materials.totalSellingPrice === 50,
    `Cost=EUR ${resCustomMat.materials.totalCost}, Selling=EUR ${resCustomMat.materials.totalSellingPrice}`
  );

  // TEST 3: Box Delivery and Collection Trips
  console.log('\n--- Subtest 3: Box Delivery & Pickup Trips ---');
  // Both deliver and collect = 2 trips
  const boxTripsJob = {
    dozen_leveren: true,
    dozen_ophalen: true,
    profiel: 'particulier',
  };
  const fixedBoxSettings = JSON.parse(JSON.stringify(defaults));
  fixedBoxSettings.dozen.verkoop_modus = 'vast';
  const resBoxTrips = pricingEngine.calculateLiftMaterialsAndBoxTrips(boxTripsJob, fixedBoxSettings);
  record(
    '2 box trips (delivery + collection) sell for exact EUR 90 in fixed mode (2 x EUR 45)',
    resBoxTrips.boxTrips.tripsCount === 2 && resBoxTrips.boxTrips.sellingPrice === 90,
    `Trips=${resBoxTrips.boxTrips.tripsCount}, Selling=EUR ${resBoxTrips.boxTrips.sellingPrice}`
  );

  // TEST 4: Zero Hardcoding - Custom Lift & Box Rates
  console.log('\n--- Subtest 4: Zero Hardcoding - Custom Settings ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  customSettings.lift.verkoop_modus = 'vast';
  customSettings.lift.eerste_uur = 150;
  customSettings.lift.per_halfuur = 75;
  customSettings.dozen.verkoop_modus = 'vast';
  customSettings.dozen.vast_rit = 55;
  const resCustom = pricingEngine.calculateLiftMaterialsAndBoxTrips({
    lift_inzet: true,
    lift_uren: 2.0, // 1h (€150) + 2 half-hours (€150) = €300
    dozen_leveren: true,
  }, customSettings);
  record(
    'Custom lift (€300) and custom box delivery trip (€55) applied correctly',
    resCustom.lift.sellingPrice === 300 && resCustom.boxTrips.sellingPrice === 55,
    `LiftSelling=EUR ${resCustom.lift.sellingPrice}, BoxTripSelling=EUR ${resCustom.boxTrips.sellingPrice}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 12 LIFT, MATERIALS & BOX TRIPS TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep12LiftMaterialsBoxTripsTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
