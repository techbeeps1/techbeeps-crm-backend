const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep17VatRegimesTests() {
  console.log('================================================================');
  console.log('🚀 TASK 17: STEP 17 - VAT REGIMES UNIT TESTS');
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

  // TEST 1: Domestic Dutch Move (Standard 21% VAT)
  console.log('--- Subtest 1: Domestic Dutch Relocation ---');
  const resNl = pricingEngine.calculateVatRegime(pricingEngine.PRESETS.A, defaults);
  record(
    'Domestic Dutch move resolves to 21% standard VAT regime (nl)',
    resNl.regime === 'nl' && resNl.vatRatePercent === 21 && resNl.isDomesticDutch === true && resNl.isConsumerInclusive === true,
    `Regime=${resNl.regime}, VatRate=${resNl.vatRatePercent}%, Domestic=${resNl.isDomesticDutch}`
  );

  // TEST 2: Non-EU Transport (Preset D: London / UK -> 0% VAT)
  console.log('\n--- Subtest 2: Non-EU Transport (0% VAT) ---');
  const resNonEu = pricingEngine.calculateVatRegime(pricingEngine.PRESETS.D, defaults);
  record(
    'Preset D (Amsterdam -> London) resolves to 0% VAT non-EU regime (nul)',
    resNonEu.regime === 'nul' && resNonEu.vatRatePercent === 0 && resNonEu.isNonEuZeroRate === true,
    `Regime=${resNonEu.regime}, VatRate=${resNonEu.vatRatePercent}%, NonEu=${resNonEu.isNonEuZeroRate}`
  );

  // TEST 3: EU B2C Consumer Move (OSS Departure Country VAT)
  console.log('\n--- Subtest 3: EU B2C Consumer Move (OSS) ---');
  const euConsumerJob = {
    land_van: 'eu',
    land_naar: 'nl',
    profiel: 'part', // Consumer (incl: true)
    btw_buitenland: 19, // Germany 19%
    btw_regime: 'auto',
  };
  const resOss = pricingEngine.calculateVatRegime(euConsumerJob, defaults);
  record(
    'EU consumer moving to NL resolves to OSS departure country VAT (19%)',
    resOss.regime === 'buitenland' && resOss.vatRatePercent === 19 && resOss.isOss === true,
    `Regime=${resOss.regime}, VatRate=${resOss.vatRatePercent}%, OSS=${resOss.isOss}`
  );

  // TEST 4: EU B2B Business Move (Reverse Charge / btw verlegd)
  console.log('\n--- Subtest 4: EU B2B Business Move (Reverse Charge) ---');
  const euBusinessJob = {
    land_van: 'nl',
    land_naar: 'eu',
    profiel: 'zak', // Business (incl: false)
    btw_regime: 'verlegd',
  };
  const resReverse = pricingEngine.calculateVatRegime(euBusinessJob, defaults);
  record(
    'EU business moving resolves to 0% VAT reverse charge (verlegd)',
    resReverse.regime === 'verlegd' && resReverse.vatRatePercent === 0 && resReverse.isReverseCharge === true,
    `Regime=${resReverse.regime}, VatRate=${resReverse.vatRatePercent}%, ReverseCharge=${resReverse.isReverseCharge}`
  );

  // TEST 5: Explicit VAT Regime Override
  console.log('\n--- Subtest 5: Explicit VAT Override ---');
  const overrideJob = {
    land_van: 'nl',
    land_naar: 'nl',
    btw_regime: 'verlegd', // Explicit override
  };
  const resOverride = pricingEngine.calculateVatRegime(overrideJob, defaults);
  record(
    'Explicit btw_regime override takes precedence over country logic',
    resOverride.regime === 'verlegd' && resOverride.isReverseCharge === true,
    `Regime=${resOverride.regime}`
  );

  // TEST 6: Zero Hardcoding - Custom Dutch VAT Rate
  console.log('\n--- Subtest 6: Custom Dutch VAT Rate Setting ---');
  const customVatSettings = JSON.parse(JSON.stringify(defaults));
  customVatSettings.comm.btw = 25; // 25% custom VAT rate
  const resCustomVat = pricingEngine.calculateVatRegime(pricingEngine.PRESETS.A, customVatSettings);
  record(
    'Custom Dutch VAT rate of 25% is dynamically applied from settings',
    resCustomVat.regime === 'nl' && resCustomVat.vatRatePercent === 25,
    `VatRate=${resCustomVat.vatRatePercent}%`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 17 VAT REGIMES TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep17VatRegimesTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
