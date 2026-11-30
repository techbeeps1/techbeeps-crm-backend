const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep09TravelHoursMileageTests() {
  console.log('================================================================');
  console.log('🚀 TASK 09: STEP 9 - TRAVEL HOURS & MILEAGE UNIT TESTS');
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

  // TEST 1: Single-Day Local Move (Preset A: 50 min, 30 km, Crew 2, 1 Day)
  console.log('--- Subtest 1: Local Travel (Preset A: 50 min, 30 km, Crew 2) ---');
  const resA = pricingEngine.calculateTravelHoursAndMileage(pricingEngine.PRESETS.A, defaults);
  // 50 min = 0.833h. Crew = 2 -> Paid man-hours = 0.833 * 2 = 1.667h
  record(
    'Preset A paid travel hours and distance',
    resA.totalDistanceKm === 30 && Math.abs(resA.oneWayDriveHours - 0.833) < 0.01 && Math.abs(resA.paidTravelManHours - 1.667) < 0.01,
    `TotalKm=${resA.totalDistanceKm}km, OneWayHours=${resA.oneWayDriveHours}h, PaidTravelManHours=${resA.paidTravelManHours}h`
  );

  // TEST 2: Long Trip Overnight (Preset D: 14.5h Driving, 1100 km, Crew 3, 3 Days)
  // In overnight stay mode, the route is driven ONCE (not 3 times)
  console.log('\n--- Subtest 2: Overnight Route Driven Once (Preset D) ---');
  const resD = pricingEngine.calculateTravelHoursAndMileage(pricingEngine.PRESETS.D, defaults);
  // 14.5h drive * 3 crew = 43.5 paid travel man-hours
  record(
    'Preset D driven once in overnight mode (1100 km, 43.5 paid travel man-hours)',
    resD.isOvernight === true && resD.totalDistanceKm === 1100 && Math.abs(resD.paidTravelManHours - 43.5) < 0.01,
    `Overnight=${resD.isOvernight}, TotalKm=${resD.totalDistanceKm}km, PaidTravelManHours=${resD.paidTravelManHours}h`
  );

  // TEST 3: Multi-Day Local Return Mileage Multiplication
  // If returning every day for 2 days, distance counts every day (50 km * 2 = 100 km)
  console.log('\n--- Subtest 3: Multi-Day Return Every Day Mileage Multiplication ---');
  const job2Days = JSON.parse(JSON.stringify(pricingEngine.PRESETS.C)); // 2 days local, route_km=50
  const res2Days = pricingEngine.calculateTravelHoursAndMileage(job2Days, defaults);
  record(
    'Preset C local return-daily multiplies distance across days (50 km * 2 days = 100 km)',
    res2Days.days === 2 && res2Days.isOvernight === false && res2Days.totalDistanceKm === 100,
    `Days=${res2Days.days}, OneWay=${res2Days.oneWayDistanceKm}km, TotalDistance=${res2Days.totalDistanceKm}km`
  );

  // TEST 4: Zero Hardcoding - Travel Multiplied by Crew Setting (per_man)
  console.log('\n--- Subtest 4: Zero Hardcoding - Toggle per_man Setting ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  customSettings.reis.per_man = false; // Travel NOT multiplied by crew
  const resNotPerMan = pricingEngine.calculateTravelHoursAndMileage(pricingEngine.PRESETS.A, customSettings);
  record(
    'per_man=false pays travel hours once without crew multiplier',
    resNotPerMan.paidTravelManHours === resNotPerMan.totalTravelHoursVehicle,
    `VehicleHours=${resNotPerMan.totalTravelHoursVehicle}h, PaidManHours=${resNotPerMan.paidTravelManHours}h`
  );

  // TEST 5: Zero Hardcoding - Paid Breaks Setting (pauze_betaald)
  console.log('\n--- Subtest 5: Zero Hardcoding - Toggle pauze_betaald Setting ---');
  customSettings.reis.pauze_betaald = true;
  const resPaidBreaks = pricingEngine.calculateTravelHoursAndMileage(pricingEngine.PRESETS.D, customSettings);
  // Preset D: 2.25 break hours * 3 crew = 6.75 paid break man-hours
  record(
    'pauze_betaald=true adds break hours * crew to paid travel time',
    resPaidBreaks.isPaidBreaks === true && Math.abs(resPaidBreaks.paidBreakManHours - 6.75) < 0.01,
    `PaidBreaks=${resPaidBreaks.isPaidBreaks}, PaidBreakManHours=${resPaidBreaks.paidBreakManHours}h`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 9 TRAVEL & MILEAGE TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep09TravelHoursMileageTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
