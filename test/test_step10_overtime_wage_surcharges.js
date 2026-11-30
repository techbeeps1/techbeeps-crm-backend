const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep10OvertimeWageSurchargesTests() {
  console.log('================================================================');
  console.log('🚀 TASK 10: STEP 10 - OVERTIME & WAGE SURCHARGES UNIT TESTS');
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

  // TEST 1: Base Wage Rate Calculation (with 30% Employer Costs)
  // EUR 16.50 * 1.30 = EUR 21.45 per hour
  console.log('--- Subtest 1: Base Wage Rate & Employer Costs ---');
  const wageStats = pricingEngine.calculateOvertimeAndWageSurcharges(pricingEngine.PRESETS.A, defaults);
  record(
    'Hourly wage with 30% employer costs equals EUR 21.45',
    wageStats.grossHourlyWage === 16.5 && wageStats.employerCostsPercent === 30 && wageStats.hourlyWageInclEmployerCosts === 21.45,
    `Gross=EUR ${wageStats.grossHourlyWage}, EmployerCost=${wageStats.employerCostsPercent}%, WageWithEmployerCost=EUR ${wageStats.hourlyWageInclEmployerCosts}`
  );

  // TEST 2: Canonical Acceptance Case (Spec Page 13)
  // "Test: duration 10 h, crew of 3, 1 day = 6 overtime hours * EUR 21.45 * 30% = EUR 38.61."
  // 10h duration on an 8h normal day = 2h overtime per man * 3 crew * 1 day = 6 overtime hours.
  // Cost = 6 * 21.45 * 0.30 = EUR 38.61
  console.log('\n--- Subtest 2: Canonical Acceptance - 10h Workday with Crew of 3 -> EUR 38.61 ---');
  // Construct a job that takes exactly 10 hours on site with crew of 3
  const exact10hJob = {
    m3: 0,
    ploeg: 3,
    wagen: 'bak',
    wagens: 1,
    route_min: 0,
    route_km: 0,
    wacht_min: 600, // 10 hours waiting/work duration
    laad: { trap: 0 },
    los: { trap: 0 },
    tijdstip: 'doordeweeks',
  };
  const res10h = pricingEngine.calculateOvertimeAndWageSurcharges(exact10hJob, defaults);
  record(
    '10h duration with crew of 3 generates exact 6.0 overtime hours',
    res10h.overtimeHours === 6.0,
    `OvertimeHours=${res10h.overtimeHours}h (Expected: 6.0h)`
  );
  record(
    '6.0 overtime hours * EUR 21.45 * 30% gives exact EUR 38.61 overtime wage cost',
    res10h.overtimeWageCost === 38.61,
    `OvertimeWageCost=EUR ${res10h.overtimeWageCost} (Expected: EUR 38.61)`
  );

  // TEST 3: Preset B Overtime Verification (7.2 Overtime Hours)
  console.log('\n--- Subtest 3: Preset B Overtime Verification (7.2h) ---');
  const resB = pricingEngine.calculateOvertimeAndWageSurcharges(pricingEngine.PRESETS.B, defaults);
  record(
    'Preset B generates exact 7.2 overtime hours',
    Math.abs(resB.overtimeHours - 7.2) < 0.05,
    `OvertimeHours=${resB.overtimeHours}h, Cost=EUR ${resB.overtimeWageCost}`
  );

  // TEST 4: Zero Hardcoding - Dynamic Wage & Overtime Settings
  console.log('\n--- Subtest 4: Zero Hardcoding - Custom Wage and Overtime Settings ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  customSettings.arbeid.loon = 20.0;           // EUR 20.00 gross wage
  customSettings.arbeid.wgl = 25;              // 25% employer costs -> EUR 25.00/h
  customSettings.arbeid.overwerk_pct = 40;     // 40% overtime surcharge
  const resCustom = pricingEngine.calculateOvertimeAndWageSurcharges(exact10hJob, customSettings);
  // Wage with employer = 20 * 1.25 = 25.00
  // Overtime cost = 6 hours * 25.00 * 0.40 = EUR 60.00
  record(
    'Custom wage (EUR 20), employer cost (25%), overtime (40%) gives EUR 60.00',
    resCustom.hourlyWageInclEmployerCosts === 25.0 && resCustom.overtimeWageCost === 60.0,
    `WageWithEmployer=EUR ${resCustom.hourlyWageInclEmployerCosts}, OvertimeCost=EUR ${resCustom.overtimeWageCost}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 10 OVERTIME & WAGE SURCHARGES TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep10OvertimeWageSurchargesTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
