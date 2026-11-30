const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep20AdviceAndWarningsTests() {
  console.log('================================================================');
  console.log('🚀 TASK 20: STEP 20 - CHECKS, WARNINGS & ADVICE ENGINE TESTS');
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

  // TEST 1: Preset B Overload and Overtime Warnings
  console.log('--- Subtest 1: Preset B Overload & Overtime Warnings ---');
  const resB = pricingEngine.calculateEngineAdviceAndWarnings(pricingEngine.PRESETS.B, defaults);
  const hasOverloadWarn = resB.warnings.some(w => w.includes('The volume (30 m³) does not fit'));
  const hasOvertimeWarn = resB.warnings.some(w => w.includes('overtime hours in this job'));
  record(
    'Preset B generates exact overload and overtime warnings',
    hasOverloadWarn && hasOvertimeWarn,
    `OverloadWarn=${hasOverloadWarn}, OvertimeWarn=${hasOvertimeWarn}, WarningsCount=${resB.warningsCount}`
  );

  // TEST 2: Preset B Advice Engine Recommends Larger Truck (bak40)
  console.log('\n--- Subtest 2: Advice Engine Upgrades Truck to bak40 ---');
  record(
    'Advice engine recommends bak40 truck so 30 m³ volume fits safely',
    resB.advice.isFeasible === true && resB.advice.advisedTruckId === 'bak40',
    `AdvisedTruck=${resB.advice.advisedTruckId}, Feasible=${resB.advice.isFeasible}`
  );

  // TEST 3: Time Window Feasibility Advice (1h Loading Window -> Crew 6)
  console.log('\n--- Subtest 3: Tight Time Window Advice (Crew of 6) ---');
  const tightWindowJob = JSON.parse(JSON.stringify(pricingEngine.PRESETS.A));
  tightWindowJob.venster = {
    laden: { van: '09:00', tot: '10:00' }, // 1 hour window
    lossen: { van: '', tot: '' },
    dag: { van: '', tot: '' },
  };
  const resTight = pricingEngine.calculateEngineAdviceAndWarnings(tightWindowJob, defaults);
  record(
    'Current crew 2 flagged infeasible for 1 hour loading window',
    resTight.jobFeasibleWithCurrentCrew === false,
    `FeasibleCurrent=${resTight.jobFeasibleWithCurrentCrew}`
  );
  record(
    'Advice engine picks feasible crew of 6 and fixed price EUR 840',
    resTight.advice.isFeasible === true && resTight.advice.advisedCrew === 6 && resTight.advice.advisedFixedPrice === 840,
    `AdvisedCrew=${resTight.advice.advisedCrew}, AdvisedFixedPrice=EUR ${resTight.advice.advisedFixedPrice}`
  );

  // TEST 4: Preset D International Regulatory Warnings
  console.log('\n--- Subtest 4: International Regulatory & Legal Warnings ---');
  const resD = pricingEngine.calculateEngineAdviceAndWarnings(pricingEngine.PRESETS.D, defaults);
  const hasTachoWarn = resD.warnings.some(w => w.includes('tachograph'));
  const hasVat0Warn = resD.warnings.some(w => w.includes('VAT 0%'));
  const hasLongTripWarn = resD.warnings.some(w => w.includes('Long trip: 3 days'));
  record(
    'Preset D generates international tachograph, VAT 0% proof, and 3-day trip warnings',
    hasTachoWarn && hasVat0Warn && hasLongTripWarn,
    `TachoWarn=${hasTachoWarn}, Vat0Warn=${hasVat0Warn}, LongTripWarn=${hasLongTripWarn}`
  );

  // TEST 5: Special Item Shortfall Warning (Upright Piano Min Crew 3)
  console.log('\n--- Subtest 5: Special Item Minimum Crew Shortfall Warning ---');
  const pianoJob = JSON.parse(JSON.stringify(pricingEngine.PRESETS.A));
  pianoJob.specials = [{ id: 'piano', n: 1 }];
  const resPiano = pricingEngine.calculateEngineAdviceAndWarnings(pianoJob, defaults);
  const hasPianoWarn = resPiano.warnings.some(w => w.includes('Upright piano needs at least 3 people'));
  record(
    'Upright piano generates warning that minimum crew 3 is required when crew is 2',
    hasPianoWarn,
    `PianoWarn=${hasPianoWarn}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 20 CHECKS, WARNINGS & ADVICE TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep20AdviceAndWarningsTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
