/**
 * B14 Verification Suite: Netherlands Decimal Half-Up Cent Rounding
 * Ensures Screen, Storage (DB calculations), and PDF formatting apply the exact
 * same decimal half-up (half away from zero) rounding rule: 1.005 -> 1.01.
 */

const assert = require('assert');
const { roundToCents, formatFixedDecimals, calculateCommercialTotals } = require('../utils/moneyCalculator');
const { roundToCents: ledgerRound } = require('../utils/financialLedger');
const { roundToTwo: routeRound } = require('../utils/routeCalculator');
const { formatDutchMoney } = require('../utils/dutchLocaleUtil');
const { formatCurrencyForPdf, generateTotalsBreakdownHtml, computeStatutoryTaxBreakdown } = require('../utils/statutoryInvoice');

function runB14Tests() {
  console.log('================================================================');
  console.log('B14: Netherlands Decimal Half-Up Cent Rounding Verification');
  console.log('================================================================\n');

  // 1. Canonical boundary cases (decimal half-up / half away from zero)
  const cases = [
    [1.005, 1.01],
    [1.015, 1.02],
    [2.675, 2.68],
    [19.995, 20],
    [35.855, 35.86],
    [100.005, 100.01],
    [1000.005, 1000.01],
    [123456.785, 123456.79],
    [0.005, 0.01],
    [1.0049999, 1],
    [-1.005, -1.01],
    [-1.015, -1.02],
    [1.005 * 10, 10.05],
    [0.1 + 0.2, 0.3],
    [0, 0],
    [NaN, 0],
    [Infinity, 0],
  ];

  for (const [input, expected] of cases) {
    assert.strictEqual(roundToCents(input), expected, `roundToCents(${input}) expected ${expected}`);
    assert.strictEqual(ledgerRound(input), expected, `financialLedger.roundToCents(${input}) expected ${expected}`);
    assert.strictEqual(routeRound(input), expected, `routeCalculator.roundToTwo(${input}) expected ${expected}`);
  }
  console.log(`  ✓ All ${cases.length} boundary cases match across moneyCalculator, financialLedger & routeCalculator`);

  // 2. Commercial totals parity (Storage / Engine)
  const calcHalfUp = calculateCommercialTotals({
    items: [{ quantity: 1, price: 1.005, btw: '0' }],
    vat: 'exclusive',
    discount: 0,
  });
  assert.strictEqual(calcHalfUp.subTotal, 1.01, '1 x 1.005 lineTotal rounds to 1.01');
  assert.strictEqual(calcHalfUp.total, 1.01, 'Total rounds to 1.01');
  assert.strictEqual(calcHalfUp.btw, '0.00');

  // Regression case: 2 x €35 @ 21% excl. VAT -> €70.00 net + €14.70 VAT = €84.70
  const calc8470 = calculateCommercialTotals({
    items: [{ quantity: 2, price: 35, btw: '21' }],
    vat: 'exclusive',
    discount: 0,
  });
  assert.strictEqual(calc8470.net, 70);
  assert.strictEqual(calc8470.btw, '14.70');
  assert.strictEqual(calc8470.total, 84.7);
  console.log('  ✓ Commercial totals (1.005 -> 1.01 and €84.70 regression) verified');

  // 3. PDF & Dutch Money Formatting parity (nl-NL + decimal half-up)
  assert.strictEqual(formatFixedDecimals(1.005, 2), '1.01');
  assert.strictEqual(formatFixedDecimals(100.005, 2), '100.01');
  assert.strictEqual(formatDutchMoney(1.005, 'nl'), '€ 1,01');
  assert.strictEqual(formatDutchMoney(1000.005, 'nl'), '€ 1.000,01');
  assert.strictEqual(formatDutchMoney(-1.005, 'nl'), '-€ 1,01');
  assert.strictEqual(formatCurrencyForPdf(1.005), '€ 1,01');
  assert.strictEqual(formatCurrencyForPdf(1000.005), '€ 1.000,01');
  assert.strictEqual(formatCurrencyForPdf(1234.56), '€ 1.234,56');

  const pdfTotalsHtml = generateTotalsBreakdownHtml(
    { subTotal: 1.005, btw: 0, total: 1.005, vat: 'exclusive' },
    '€',
    null,
    'nl'
  );
  assert.ok(pdfTotalsHtml.includes('€ 1,01'), 'PDF totals card must render 1.005 as € 1,01');
  assert.ok(!pdfTotalsHtml.includes('1.00') && !pdfTotalsHtml.includes('1,00'), 'PDF totals card must not render 1.00/1,00');
  console.log('  ✓ PDF & Dutch currency formatters match € 1,01 / € 1.000,01');

  // 4. Disabled items excluded from statutory BTW breakdown
  const breakdown = computeStatutoryTaxBreakdown(
    [
      { quantity: 1, price: 100, btw: '21', enabled: true },
      { quantity: 1, price: 50, btw: '9', enabled: false },
    ],
    100,
    0,
    'exclusive'
  );
  assert.strictEqual(breakdown.length, 1);
  assert.strictEqual(breakdown[0].rate, 21);
  assert.strictEqual(breakdown[0].vatAmount, 21);
  console.log('  ✓ Statutory BTW breakdown excludes disabled line items');

  console.log('\n================================================================');
  console.log('  ALL B14 ROUNDING CHECKS PASSED!');
  console.log('================================================================');
}

runB14Tests();
