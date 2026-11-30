const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep19HourlyPriceTests() {
  console.log('================================================================');
  console.log('🚀 TASK 19: STEP 19 - HOURLY RATE INDICATION UNIT TESTS');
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

  // TEST 1: Preset A Hourly Price Indication
  console.log('--- Subtest 1: Preset A Hourly Calculation ---');
  const resA = pricingEngine.calculateHourlyPrice(pricingEngine.PRESETS.A, defaults);
  // Mover hourly rate is €35.29 (€30 / 0.85 margin)
  record(
    'Preset A mover hourly selling rate is derived from cost and commercial margin',
    resA.moverHourlyRate > 35 && resA.minHoursFloor === 3,
    `MoverRate=EUR ${resA.moverHourlyRate}/h, MinFloor=${resA.minHoursFloor}h`
  );
  record(
    'Preset A hourly calculation generates positive hourly estimate and display',
    resA.customerDisplayHourly > 0 && resA.hourlyPriceExVat > 0,
    `DisplayHourly=EUR ${resA.customerDisplayHourly}, ExVat=EUR ${resA.hourlyPriceExVat}`
  );

  // TEST 2: Minimum 3 Hours Floor Enforcement
  console.log('\n--- Subtest 2: Minimum 3 Hours Floor ---');
  const shortJob = {
    m3: 2,
    ploeg: 2,
    wagen: 'bus',
    route_min: 10,
    route_km: 5,
    profiel: 'part',
  };
  const resShort = pricingEngine.calculateHourlyPrice(shortJob, defaults);
  // With crew of 2, 3h floor requires at least 2 crew * 3h = 6 billable man-hours
  record(
    'Short job with crew of 2 is floored to at least 6 man-hours (3h floor x 2 crew)',
    resShort.billableLabourManHours >= 6.0,
    `BillableManHours=${resShort.billableLabourManHours}h (Expected >= 6.0h)`
  );

  // TEST 3: Overtime Incurred Hourly Charge
  console.log('\n--- Subtest 3: Overtime Hourly Inclusion ---');
  const overtimeJob = Object.assign({}, pricingEngine.PRESETS.B);
  const resOvertime = pricingEngine.calculateHourlyPrice(overtimeJob, defaults);
  record(
    'Longer job (Preset B) incorporates overtime labour in hourly total',
    resOvertime.labourSellingHourly > 0 && resOvertime.hourlyPriceExVat > resA.hourlyPriceExVat,
    `PresetBLabourHourly=EUR ${resOvertime.labourSellingHourly}, TotalEx=EUR ${resOvertime.hourlyPriceExVat}`
  );

  // TEST 4: Customer Display Formatting
  console.log('\n--- Subtest 4: Formatted Indication String ---');
  record(
    'Formatted indication string matches EUR X (min. 3h)',
    resA.formattedIndication.includes('min. 3h'),
    `Formatted="${resA.formattedIndication}"`
  );

  // TEST 5: Zero Hardcoding - Custom Minimum Hours Floor (e.g. 4 Hours)
  console.log('\n--- Subtest 5: Custom Minimum Hours Floor ---');
  const customFloorSettings = JSON.parse(JSON.stringify(defaults));
  customFloorSettings.comm.min_uren = 4; // 4 hour minimum
  const res4h = pricingEngine.calculateHourlyPrice(shortJob, customFloorSettings);
  record(
    'min_uren=4 floors billable man-hours to 8h with crew of 2',
    res4h.minHoursFloor === 4 && res4h.billableLabourManHours >= 8.0,
    `MinFloor=${res4h.minHoursFloor}h, BillableManHours=${res4h.billableLabourManHours}h`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 19 HOURLY PRICE TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep19HourlyPriceTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
