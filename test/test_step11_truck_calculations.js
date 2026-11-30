const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep11TruckCalculationsTests() {
  console.log('================================================================');
  console.log('🚀 TASK 11: STEP 11 - TRUCK CALCULATIONS (3 MODES) UNIT TESTS');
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

  // TEST 1: Preset A Default Truck Calculation (Bakwagen 22 m³)
  console.log('--- Subtest 1: Preset A Truck Calculation ---');
  const resA = pricingEngine.calculateTruckPricing(pricingEngine.PRESETS.A, defaults);
  record(
    'Preset A truck identified as bakwagen 22 m³ without overload',
    resA.truckId === 'bak' && resA.capacityM3 === 22 && resA.trucksCount === 1 && resA.isOverloaded === false,
    `Truck=${resA.truckName}, Cap=${resA.capacityM3}m³, Overloaded=${resA.isOverloaded}`
  );
  record(
    'Preset A truck cost calculated from day, hours and km rates',
    resA.cost > 0 && resA.fixedSellingPrice > resA.cost,
    `Cost=EUR ${resA.cost}, FixedSelling=EUR ${resA.fixedSellingPrice}`
  );

  // TEST 2: Truck Overload Detection (Preset B: 30 m³ in 22 m³ truck)
  console.log('\n--- Subtest 2: Overload Detection (Preset B) ---');
  const resB = pricingEngine.calculateTruckPricing(pricingEngine.PRESETS.B, defaults);
  record(
    'Preset B 30 m³ in single 22 m³ truck flags isOverloaded=true',
    resB.truckId === 'bak' && resB.trucksCount === 1 && resB.isOverloaded === true,
    `TotalCap=${resB.totalCapacityM3}m³, JobM3=30m³, Overloaded=${resB.isOverloaded}`
  );

  // TEST 3: Multiple Trucks (2 × Bakwagen = 44 m³)
  console.log('\n--- Subtest 3: Multiple Trucks Deployment ---');
  const multiJob = Object.assign({}, pricingEngine.PRESETS.B, { wagens: 2 });
  const resMulti = pricingEngine.calculateTruckPricing(multiJob, defaults);
  record(
    '2 trucks double capacity to 44 m³ and eliminates overload for 30 m³',
    resMulti.trucksCount === 2 && resMulti.totalCapacityM3 === 44 && resMulti.isOverloaded === false,
    `Trucks=${resMulti.trucksCount}, TotalCap=${resMulti.totalCapacityM3}m³, Overloaded=${resMulti.isOverloaded}`
  );

  // TEST 4: Three Selling Modes Verification
  console.log('\n--- Subtest 4: Three Selling Modes Verification ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  const testTruck = customSettings.wagens.find(w => w.id === 'bak');

  // 4A: Derived Mode ('afgeleid')
  testTruck.verkoop_modus = 'afgeleid';
  const resAfgeleid = pricingEngine.calculateTruckPricing(pricingEngine.PRESETS.A, customSettings);
  record(
    'Mode afgeleid sells truck cost marked up by commercial margin',
    resAfgeleid.mode === 'afgeleid' && resAfgeleid.fixedSellingPrice > resAfgeleid.cost,
    `Mode=${resAfgeleid.mode}, Cost=EUR ${resAfgeleid.cost}, Selling=EUR ${resAfgeleid.fixedSellingPrice}`
  );

  // 4B: Per Hour / KM Mode ('uur_km')
  testTruck.verkoop_modus = 'uur_km';
  testTruck.verkoop_uur = 45;
  testTruck.verkoop_km = 0.90;
  const resUurKm = pricingEngine.calculateTruckPricing(pricingEngine.PRESETS.A, customSettings);
  // Preset A: km = 30. gratis_km = 0 -> billableKm = 30. verkoop = 1 * (45 * duration + 30 * 0.90)
  record(
    'Mode uur_km calculates selling price from hourly and billable km rates',
    resUurKm.mode === 'uur_km' && resUurKm.billableKm === 30 && resUurKm.fixedSellingPrice > 0,
    `Mode=${resUurKm.mode}, BillableKm=${resUurKm.billableKm}, Selling=EUR ${resUurKm.fixedSellingPrice}`
  );

  // 4C: Per Deployment Mode ('per_inzet')
  testTruck.verkoop_modus = 'per_inzet';
  testTruck.verkoop_inzet = 175;
  testTruck.km_incl = 100;
  testTruck.verkoop_km = 0.85;
  const resPerInzet = pricingEngine.calculateTruckPricing(pricingEngine.PRESETS.A, customSettings);
  record(
    'Mode per_inzet uses fixed deployment fee + excess km fee',
    resPerInzet.mode === 'per_inzet' && resPerInzet.fixedSellingPrice === 175,
    `Mode=${resPerInzet.mode}, Selling=EUR ${resPerInzet.fixedSellingPrice}`
  );

  // TEST 5: Free KM Deductions Setting
  console.log('\n--- Subtest 5: Free KM Deductions ---');
  customSettings.reis.gratis_km = 20; // 20 free km
  testTruck.verkoop_modus = 'uur_km';
  const resFreeKm = pricingEngine.calculateTruckPricing(pricingEngine.PRESETS.A, customSettings); // 30 km total
  record(
    'gratis_km=20 leaves 10 billable km on 30 km trip',
    resFreeKm.totalKm === 30 && resFreeKm.freeKm === 20 && resFreeKm.billableKm === 10,
    `TotalKm=${resFreeKm.totalKm}, FreeKm=${resFreeKm.freeKm}, BillableKm=${resFreeKm.billableKm}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 11 TRUCK CALCULATION TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep11TruckCalculationsTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
