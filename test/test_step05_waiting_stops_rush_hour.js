const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep05TravelWaitingStopsTests() {
  console.log('================================================================');
  console.log('🚀 TASK 05: STEP 5 - WAITING, EXTRA STOPS, DETOURS & RUSH HOUR');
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

  // TEST 1: Base Travel without Rush Hour or Extra Stops
  console.log('--- Subtest 1: Base Route (50 min, 30 km, No Rush) ---');
  const baseJob = { route_min: 50, route_km: 30, spits: false };
  const resBase = pricingEngine.calculateTravelWaitingAndStops(baseJob, defaults);
  record(
    'Base driving time and distance',
    resBase.effectiveDrivingMinutes === 50 && resBase.totalRouteKm === 30 && resBase.totalWaitingMinutes === 0,
    `DriveMin=${resBase.effectiveDrivingMinutes}m, TotalKm=${resBase.totalRouteKm}km, Waiting=${resBase.totalWaitingMinutes}m`
  );

  // TEST 2: Rush Hour Drive Time Multiplier (+20%)
  console.log('\n--- Subtest 2: Rush Hour Multiplier (+20%) ---');
  const rushJob = { route_min: 50, route_km: 30, spits: true };
  const resRush = pricingEngine.calculateTravelWaitingAndStops(rushJob, defaults);
  // Expected: 50 * 1.20 = 60.0 minutes (1.0 hour)
  record(
    'Rush hour 20% surcharge on driving minutes',
    resRush.isRushHour === true && resRush.rushHourMultiplier === 1.2 && resRush.effectiveDrivingMinutes === 60,
    `Multiplier=${resRush.rushHourMultiplier}, Base=50m -> Rush=${resRush.effectiveDrivingMinutes}m (${resRush.effectiveDrivingHours}h)`
  );

  // TEST 3: Extra Stops with Detour and Fixed Stop Waiting
  // Stop: 20 min detour, 10 km detour, fixed stop time = 20 min
  console.log('\n--- Subtest 3: Extra Stops with Detours & Fixed Stop Waiting ---');
  const stopJob = {
    route_min: 50,
    route_km: 30,
    spits: false,
    stops: [
      { naam: 'Extra Stop', omrij_min: 20, omrij_km: 10, kosten: 25 },
    ],
  };
  const resStop = pricingEngine.calculateTravelWaitingAndStops(stopJob, defaults);
  // Effective drive = 50 + 20 = 70 min
  // Total route km = 30 + 10 = 40 km
  // Stop waiting = 1 stop * 20 min = 20 min = 0.333h
  record(
    'Extra stop adds detour minutes and km',
    resStop.effectiveDrivingMinutes === 70 && resStop.totalRouteKm === 40,
    `DriveMin=${resStop.effectiveDrivingMinutes}m, TotalKm=${resStop.totalRouteKm}km`
  );
  record(
    'Extra stop fixed waiting time (20 min)',
    resStop.extraStopsCount === 1 && resStop.stopsWaitingMinutes === 20 && Math.abs(resStop.totalWaitingHours - 0.333) < 0.01,
    `Stops=${resStop.extraStopsCount}, StopWaiting=${resStop.stopsWaitingMinutes}m (${resStop.totalWaitingHours}h)`
  );

  // TEST 4: Customs Border Crossing & Border Waiting
  // Non-EU border crossing (e.g. Amsterdam -> London: land_naar = 'buiten')
  // 1 border crossing -> 60 min waiting at border
  console.log('\n--- Subtest 4: Customs Border Crossing & Waiting (60 min) ---');
  const customsJob = {
    land_van: 'nl',
    land_naar: 'buiten',
    route_min: 870,
    route_km: 550,
  };
  const resCustoms = pricingEngine.calculateTravelWaitingAndStops(customsJob, defaults);
  record(
    '1 customs border crossing with 60 min border waiting',
    resCustoms.borderCrossingsCount === 1 && resCustoms.borderWaitingMinutes === 60 && resCustoms.borderWaitingHours === 1.0,
    `BorderCrossings=${resCustoms.borderCrossingsCount}, BorderWaiting=${resCustoms.borderWaitingMinutes}m (${resCustoms.borderWaitingHours}h)`
  );

  // TEST 5: Zero Hardcoding - Dynamic Rush Hour & Stop Settings
  console.log('\n--- Subtest 5: Zero Hardcoding - Custom Rush Hour & Stop Settings ---');
  const customTravelSettings = JSON.parse(JSON.stringify(defaults));
  customTravelSettings.reis.spits_pct = 25; // +25% in rush hour
  customTravelSettings.reis.stop_min = 30;   // 30 min per stop
  const resCustom = pricingEngine.calculateTravelWaitingAndStops({ route_min: 40, route_km: 20, spits: true, extra_stops: 2 }, customTravelSettings);
  // Drive: 40 * 1.25 = 50 min. Stops waiting: 2 * 30 = 60 min = 1.0h
  record(
    'Custom rush hour (+25%) and stop waiting (30m per stop)',
    resCustom.effectiveDrivingMinutes === 50 && resCustom.stopsWaitingMinutes === 60 && resCustom.totalWaitingHours === 1.0,
    `DriveMin=${resCustom.effectiveDrivingMinutes}m, WaitingHours=${resCustom.totalWaitingHours}h`
  );

  // TEST 6: Canonical Acceptance Criteria (Spec Page 14)
  // "Test: B with an extra unloading address of 5 m³ on the 3rd floor via stairs, a 20 min and 10 km detour and EUR 25 parking costs = fixed price EUR 2,150 instead of EUR 1,970."
  console.log('\n--- Subtest 6: Canonical Acceptance - Preset B + Extra Stop ---');
  const jobBExtraStop = JSON.parse(JSON.stringify(pricingEngine.PRESETS.B));
  jobBExtraStop.stops = [
    { naam: 'Extra unloading stop', soort: 'los', m3: 5, trap: 3, omrij_min: 20, omrij_km: 10, kosten: 25 },
  ];
  const calcBExtra = pricingEngine.calc(defaults, jobBExtraStop);
  record(
    'Preset B + Extra Stop gives exact EUR 2,150 (vs EUR 1,970 base)',
    calcBExtra.vastShow === 2150,
    `FixedPrice=EUR ${calcBExtra.vastShow} (Expected: EUR 2150)`
  );

  // TEST 7: UI / Legacy extra_stops alias payload & Step 13 stops pass-through parity
  console.log('\n--- Subtest 7: UI/Alias extra_stops Mapping & Pass-Through Parity ---');
  const jobBExtraAlias = JSON.parse(JSON.stringify(pricingEngine.PRESETS.B));
  jobBExtraAlias.extra_stops = [
    { type: 'unload', m3: 5, floor: 3, detourMinutes: 20, detourKm: 10, costs: 25 },
  ];
  const calcBExtraAlias = pricingEngine.calc(defaults, jobBExtraAlias);
  const passThroughCanonical = pricingEngine.calculatePassThroughCostsAndInsurance(jobBExtraStop, defaults);
  record(
    'UI/Alias extra_stops payload on Preset B gives exact EUR 2,150 and EUR 25 stop pass-through',
    calcBExtraAlias.vastShow === 2150 && passThroughCanonical.stopCosts === 25,
    `AliasFixedPrice=EUR ${calcBExtraAlias.vastShow}, StopPassThrough=EUR ${passThroughCanonical.stopCosts}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 5 WAITING, STOPS & RUSH HOUR TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep05TravelWaitingStopsTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
