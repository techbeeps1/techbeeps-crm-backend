const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const { assertSafeTestEnvironment } = require('../utils/testEnvironmentGuard');

let passedTests = 0;
let failedTests = 0;

function assert(condition, testName, detail = '') {
  if (condition) {
    console.log(`  [PASS] ${testName}`);
    passedTests++;
  } else {
    console.error(`  [FAIL] ${testName} - ${detail}`);
    failedTests++;
  }
}

async function runVerification() {
  console.log('\n======================================================');
  console.log('TASK 20 [UM3-123] AUTOMATED VERIFICATION: TEST ENV GUARD');
  console.log('======================================================\n');

  // Preserve original environment variables
  const origNodeEnv = process.env.NODE_ENV;
  const origIsProd = process.env.IS_PRODUCTION;
  const origIsStaging = process.env.IS_STAGING;
  const origAllowTest = process.env.ALLOW_TESTS_ON_PRODUCTION;
  const origMongoUri = process.env.MONGO_URI;
  const origMongoUrl = process.env.MONGO_URL;
  const origTestMongoUri = process.env.TEST_MONGO_URI;

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Safe Execution in Local Development / Staging
    // -------------------------------------------------------------------------
    console.log('--- Section 1: Standard Local / Staging Safety Check ---');
    delete process.env.IS_PRODUCTION;
    delete process.env.TEST_MONGO_URI;
    delete process.env.MONGO_URL;
    process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/crm_test';
    process.env.NODE_ENV = 'development';

    const resultDev = assertSafeTestEnvironment({ throwError: false });
    assert(resultDev.safe === true, 'Test 1.1: Guard permits tests on local development database');
    assert(resultDev.isStaging !== undefined, 'Test 1.2: Guard reports staging status correctly');

    // -------------------------------------------------------------------------
    // TEST 2: Strict Block on Production (NODE_ENV=production)
    // -------------------------------------------------------------------------
    console.log('\n--- Section 2: Production Guard Block ---');
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_TESTS_ON_PRODUCTION;

    let blockedByNodeEnv = false;
    try {
      assertSafeTestEnvironment();
    } catch (err) {
      if (err.code === 'PRODUCTION_GUARD_TRIGGERED') {
        blockedByNodeEnv = true;
      }
    }
    assert(blockedByNodeEnv === true, 'Test 2.1: Tests strictly blocked when NODE_ENV === "production"');

    // -------------------------------------------------------------------------
    // TEST 3: Strict Block when IS_PRODUCTION === 'true'
    // -------------------------------------------------------------------------
    console.log('\n--- Section 3: IS_PRODUCTION Guard Block ---');
    process.env.NODE_ENV = 'test';
    process.env.IS_PRODUCTION = 'true';
    delete process.env.ALLOW_TESTS_ON_PRODUCTION;

    let blockedByIsProd = false;
    try {
      assertSafeTestEnvironment();
    } catch (err) {
      if (err.code === 'PRODUCTION_GUARD_TRIGGERED') {
        blockedByIsProd = true;
      }
    }
    assert(blockedByIsProd === true, 'Test 3.1: Tests strictly blocked when IS_PRODUCTION === "true"');

    // Non-throwing mode check
    const nonThrowResult = assertSafeTestEnvironment({ throwError: false });
    assert(nonThrowResult.safe === false, 'Test 3.2: Non-throwing mode returns safe: false');
    assert(nonThrowResult.reason === 'PRODUCTION_ENVIRONMENT', 'Test 3.3: Reason reported as PRODUCTION_ENVIRONMENT');

    // -------------------------------------------------------------------------
    // TEST 4: Authorized Audit Override Flag
    // -------------------------------------------------------------------------
    console.log('\n--- Section 4: Authorized Production Probe Override ---');
    process.env.ALLOW_TESTS_ON_PRODUCTION = 'true';

    let allowedWithOverride = false;
    try {
      const overrideResult = assertSafeTestEnvironment();
      allowedWithOverride = overrideResult.safe === true;
    } catch (err) {
      allowedWithOverride = false;
    }
    assert(
      allowedWithOverride === true,
      'Test 4.1: Explicit ALLOW_TESTS_ON_PRODUCTION=true permits controlled audit probes'
    );

    // -------------------------------------------------------------------------
    // TEST 5: Remote / Atlas Production DB Guard Even in Development Mode
    // -------------------------------------------------------------------------
    console.log('\n--- Section 5: Remote Production DB Guard ---');
    delete process.env.ALLOW_TESTS_ON_PRODUCTION;
    delete process.env.IS_PRODUCTION;
    delete process.env.IS_STAGING;
    process.env.NODE_ENV = 'development';
    process.env.MONGO_URI = 'mongodb+srv://user:pass@cluster0.example.mongodb.net/CRMatlas?retryWrites=true';

    const blockedRemote = assertSafeTestEnvironment({ throwError: false });
    assert(blockedRemote.safe === false, 'Test 5.1: Guard blocks remote CRMatlas URI even when NODE_ENV=development');
    assert(blockedRemote.reason === 'PRODUCTION_DATABASE_URI', 'Test 5.2: Reason reported as PRODUCTION_DATABASE_URI');

    process.env.IS_STAGING = 'true';
    process.env.MONGO_URI = 'mongodb+srv://user:pass@cluster0.example.mongodb.net/crm_staging_test?retryWrites=true';
    const allowedStaging = assertSafeTestEnvironment({ throwError: false });
    assert(allowedStaging.safe === true, 'Test 5.3: Guard allows remote staging DB when IS_STAGING=true and DB name is staging/test');

  } catch (err) {
    console.error('Error during test execution:', err);
    failedTests++;
  } finally {
    // Restore original environment variables
    if (origNodeEnv !== undefined) process.env.NODE_ENV = origNodeEnv; else delete process.env.NODE_ENV;
    if (origIsProd !== undefined) process.env.IS_PRODUCTION = origIsProd; else delete process.env.IS_PRODUCTION;
    if (origIsStaging !== undefined) process.env.IS_STAGING = origIsStaging; else delete process.env.IS_STAGING;
    if (origAllowTest !== undefined) process.env.ALLOW_TESTS_ON_PRODUCTION = origAllowTest; else delete process.env.ALLOW_TESTS_ON_PRODUCTION;
    if (origMongoUri !== undefined) process.env.MONGO_URI = origMongoUri; else delete process.env.MONGO_URI;
    if (origMongoUrl !== undefined) process.env.MONGO_URL = origMongoUrl; else delete process.env.MONGO_URL;
    if (origTestMongoUri !== undefined) process.env.TEST_MONGO_URI = origTestMongoUri; else delete process.env.TEST_MONGO_URI;
  }

  console.log('\n======================================================');
  console.log(`TEST RESULTS: ${passedTests} PASSED, ${failedTests} FAILED`);
  console.log('======================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runVerification();
