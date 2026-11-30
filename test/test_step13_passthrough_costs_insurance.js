const assert = require('assert');
const pricingEngine = require('../services/pricingEngineV3Service');

async function runStep13PassThroughCostsInsuranceTests() {
  console.log('================================================================');
  console.log('🚀 TASK 13: STEP 13 - PASS-THROUGH COSTS & INSURANCE UNIT TESTS');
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

  // TEST 1: Preset D Overnight Accommodation Costs (3 Crew, 2 Nights)
  console.log('--- Subtest 1: Preset D Overnight Accommodation ---');
  const resD = pricingEngine.calculatePassThroughCostsAndInsurance(pricingEngine.PRESETS.D, defaults);
  // 2 nights * 3 crew * €90 = €540 hotel
  // 3 days * 3 crew * €35 = €315 daily allowance
  // Total accommodation = €855
  record(
    'Preset D accommodation calculates exact EUR 540 hotel and EUR 315 allowance',
    resD.accommodation.nights === 2 && resD.accommodation.hotelCost === 540 && resD.accommodation.dailyAllowanceCost === 315,
    `Nights=${resD.accommodation.nights}, Hotel=EUR ${resD.accommodation.hotelCost}, Allowance=EUR ${resD.accommodation.dailyAllowanceCost}`
  );
  record(
    'Total accommodation pass-through equals EUR 855',
    resD.accommodation.totalAccommodationCost === 855,
    `TotalAccommodation=EUR ${resD.accommodation.totalAccommodationCost}`
  );

  // TEST 2: Goods In Transit Insurance Premium (Configured at 0.15%)
  console.log('\n--- Subtest 2: Goods In Transit Insurance Premium ---');
  const insuredSettings = JSON.parse(JSON.stringify(defaults));
  insuredSettings.verzekering.premie_pct = 0.15;
  insuredSettings.verzekering.certificaat_prijs = 25;
  const insuredJob = {
    verz_waarde: 50000, // €50,000 declared goods value
    certificaat: true,  // Certificate requested (€25)
    profiel: 'particulier',
  };
  const resInsured = pricingEngine.calculatePassThroughCostsAndInsurance(insuredJob, insuredSettings);
  // €50,000 * 0.15% = €75.00 premium
  record(
    'Goods value EUR 50,000 generates EUR 75 insurance premium (0.15%)',
    resInsured.insurance.goodsValue === 50000 && resInsured.insurance.premiumPercent === 0.15 && resInsured.insurance.premiumCost === 75,
    `Value=EUR ${resInsured.insurance.goodsValue}, PremiePct=${resInsured.insurance.premiumPercent}%, Cost=EUR ${resInsured.insurance.premiumCost}`
  );
  record(
    'Insurance certificate adds exact EUR 25 certificate fee',
    resInsured.insurance.certificatePrice === 25,
    `Certificate=EUR ${resInsured.insurance.certificatePrice}`
  );

  // TEST 3: Third Parties, Tolls & Extra Stops Costs
  console.log('\n--- Subtest 3: Third Parties, Tolls & Stop Costs ---');
  const passThroughJob = {
    derden: 250, // Third party crane / permit
    tol: 120,    // Ferry and highway tolls
    extra_stops: [
      { adres: 'Stop 1', kosten: 35 },
      { adres: 'Stop 2', kosten: 15 },
    ],
    profiel: 'particulier',
  };
  const resPass = pricingEngine.calculatePassThroughCostsAndInsurance(passThroughJob, defaults);
  // Total = 250 + 120 + 50 = 420
  record(
    'Third parties (€250) + tolls (€120) + stops (€50) = EUR 420 pass-through cost',
    resPass.thirdPartyCost === 250 && resPass.tollAndFerryCost === 120 && resPass.stopCosts === 50 && resPass.totalPassThroughCost === 420,
    `ThirdParty=EUR ${resPass.thirdPartyCost}, Toll=EUR ${resPass.tollAndFerryCost}, Stops=EUR ${resPass.stopCosts}, Total=EUR ${resPass.totalPassThroughCost}`
  );

  // TEST 4: Zero Markup on Pass-Through vs Markup Toggle
  console.log('\n--- Subtest 4: Pass-Through Markup Toggle ---');
  record(
    'Default settings pass-through selling price equals cost (0% commercial markup)',
    resPass.markupOnPassThroughEnabled === false && resPass.totalPassThroughSelling === resPass.totalPassThroughCost,
    `Cost=EUR ${resPass.totalPassThroughCost}, Selling=EUR ${resPass.totalPassThroughSelling}`
  );

  const customMarkupSettings = JSON.parse(JSON.stringify(defaults));
  customMarkupSettings.reis.marge_op_doorbelast = true; // Enable markup on pass-through
  const resMarkup = pricingEngine.calculatePassThroughCostsAndInsurance(passThroughJob, customMarkupSettings);
  // €420 / 0.85 = €494.12
  record(
    'marge_op_doorbelast=true applies commercial margin to pass-through',
    resMarkup.markupOnPassThroughEnabled === true && Math.abs(resMarkup.totalPassThroughSelling - 494.12) < 0.01,
    `MarkupEnabled=${resMarkup.markupOnPassThroughEnabled}, Selling=EUR ${resMarkup.totalPassThroughSelling}`
  );

  // TEST 5: Zero Hardcoding - Custom Hotel, Allowance & Premium Rates
  console.log('\n--- Subtest 5: Zero Hardcoding - Custom Rates ---');
  const customRatesSettings = JSON.parse(JSON.stringify(defaults));
  customRatesSettings.reis.hotel = 110;
  customRatesSettings.reis.dagvergoeding = 40;
  customRatesSettings.verzekering.premie_pct = 0.25;
  customRatesSettings.verzekering.certificaat_prijs = 35;
  const resCustomRates = pricingEngine.calculatePassThroughCostsAndInsurance({
    nachten: 1,
    ploeg: 2,
    verz_waarde: 20000,
    certificaat: true,
  }, customRatesSettings);
  // Hotel: 1 * 2 * €110 = €220. Allowance: 2 * 2 * €40 = €160. Total acc = €380.
  // Premium: €20,000 * 0.25% = €50. Cert = €35.
  // Total pass-through cost = 380 + 50 = €430.
  record(
    'Custom rates (€110 hotel, €40 allowance, 0.25% insurance) apply accurately',
    resCustomRates.accommodation.totalAccommodationCost === 380 &&
    resCustomRates.insurance.premiumCost === 50 &&
    resCustomRates.insurance.certificatePrice === 35 &&
    resCustomRates.totalPassThroughCost === 430,
    `Acc=EUR ${resCustomRates.accommodation.totalAccommodationCost}, Premie=EUR ${resCustomRates.insurance.premiumCost}, Cert=EUR ${resCustomRates.insurance.certificatePrice}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL ${passed} STEP 13 PASS-THROUGH & INSURANCE TESTS PASSED 100%!`);
  console.log('================================================================\n');
}

runStep13PassThroughCostsInsuranceTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
