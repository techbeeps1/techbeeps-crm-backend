const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep16TimingSurchargesTests() {
  console.log('================================================================');
  console.log('🚀 TASK 16: STEP 16 - TIMING SURCHARGES UNIT TESTS');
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

  // TEST 1: Default Weekday Move (0% Surcharge)
  console.log('--- Subtest 1: Weekday Move (0% Surcharge) ---');
  const resWeekday = pricingEngine.calculateTimingSellingSurcharges(pricingEngine.PRESETS.A, defaults);
  record(
    'Weekday move has 0% timing surcharge and EUR 0 selling surcharge',
    resWeekday.timingType === 'doordeweeks' && resWeekday.totalTimingPercent === 0 && resWeekday.timingSellingSurcharge === 0,
    `Type=${resWeekday.timingType}, TotalPct=${resWeekday.totalTimingPercent}%, SellingSurcharge=EUR ${resWeekday.timingSellingSurcharge}`
  );

  // TEST 2: Saturday Move (+25% Surcharge)
  console.log('\n--- Subtest 2: Saturday Move (+25% Surcharge) ---');
  const satJob = Object.assign({}, pricingEngine.PRESETS.A, { tijdstip: 'zaterdag' });
  const resSat = pricingEngine.calculateTimingSellingSurcharges(satJob, defaults);
  const expectedSat = Math.round((0.25 * resSat.baseLabourCost / (1 - resSat.commercialMarginPercent / 100)) * 100) / 100;
  record(
    'Saturday move adds +25% timing surcharge on labour selling price',
    resSat.timingType === 'zaterdag' && resSat.timingSurchargePercent === 25 && Math.abs(resSat.timingSellingSurcharge - expectedSat) < 0.05,
    `LabourCost=EUR ${resSat.baseLabourCost}, SurchargePct=${resSat.timingSurchargePercent}%, SellingSurcharge=EUR ${resSat.timingSellingSurcharge}`
  );

  // TEST 3: Sunday Move (+75% Surcharge)
  console.log('\n--- Subtest 3: Sunday Move (+75% Surcharge) ---');
  const sunJob = Object.assign({}, pricingEngine.PRESETS.A, { tijdstip: 'zondag' });
  const resSun = pricingEngine.calculateTimingSellingSurcharges(sunJob, defaults);
  const expectedSun = Math.round((0.75 * resSun.baseLabourCost / (1 - resSun.commercialMarginPercent / 100)) * 100) / 100;
  record(
    'Sunday move adds +75% timing surcharge',
    resSun.timingType === 'zondag' && resSun.timingSurchargePercent === 75 && Math.abs(resSun.timingSellingSurcharge - expectedSun) < 0.05,
    `SurchargePct=${resSun.timingSurchargePercent}%, SellingSurcharge=EUR ${resSun.timingSellingSurcharge}`
  );

  // TEST 4: Rush Surcharge (Configured at 10%)
  console.log('\n--- Subtest 4: Rush Mode Surcharge (+10%) ---');
  const rushSettings = JSON.parse(JSON.stringify(defaults));
  rushSettings.toeslag.spoed = 10;
  const rushJob = Object.assign({}, pricingEngine.PRESETS.A, { spoed: true });
  const resRush = pricingEngine.calculateTimingSellingSurcharges(rushJob, rushSettings);
  record(
    'Rush flag adds +10% rush surcharge on weekday',
    resRush.isRush === true && resRush.rushSurchargePercent === 10 && resRush.totalTimingPercent === 10 && resRush.timingSellingSurcharge > 0,
    `RushPct=${resRush.rushSurchargePercent}%, TotalPct=${resRush.totalTimingPercent}%, SellingSurcharge=EUR ${resRush.timingSellingSurcharge}`
  );

  // TEST 5: Combined Sunday + Rush (+75% + 10% = 85%)
  console.log('\n--- Subtest 5: Combined Sunday + Rush (+85%) ---');
  const sunRushJob = Object.assign({}, pricingEngine.PRESETS.A, { tijdstip: 'zondag', spoed: true });
  const resSunRush = pricingEngine.calculateTimingSellingSurcharges(sunRushJob, rushSettings);
  record(
    'Sunday + Rush combines to 85% total timing selling surcharge',
    resSunRush.totalTimingPercent === 85 && resSunRush.timingSellingSurcharge > resSun.timingSellingSurcharge,
    `TotalPct=${resSunRush.totalTimingPercent}%, Surcharge=EUR ${resSunRush.timingSellingSurcharge}`
  );

  // TEST 6: Zero Hardcoding - Custom Timing Surcharge Settings
  console.log('\n--- Subtest 6: Custom Timing Surcharges ---');
  const customSettings = JSON.parse(JSON.stringify(defaults));
  customSettings.toeslag.zaterdag = 35; // 35% Saturday
  customSettings.toeslag.spoed = 20;    // 20% Rush
  const resCustom = pricingEngine.calculateTimingSellingSurcharges({
    tijdstip: 'zaterdag',
    spoed: true,
  }, customSettings);
  record(
    'Custom settings (35% sat + 20% rush = 55%) calculated dynamically',
    resCustom.timingSurchargePercent === 35 && resCustom.rushSurchargePercent === 20 && resCustom.totalTimingPercent === 55,
    `TimingPct=${resCustom.timingSurchargePercent}%, RushPct=${resCustom.rushSurchargePercent}%, TotalPct=${resCustom.totalTimingPercent}%`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 16 TIMING SURCHARGES TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep16TimingSurchargesTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
