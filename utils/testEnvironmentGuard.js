/**
 * Test Environment Safety Guard (Task 20 [UM3-123])
 * 
 * Protects production databases from accidental pollution, execution, or record deletion
 * by standalone test suites (test_exec*).
 */

const { isStagingEnvironment } = require('./sequenceGenerator');

function isLocalMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return true;
  return /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(uri.trim());
}

function extractMongoDbName(uri) {
  if (!uri || typeof uri !== 'string') return '';
  const match = uri.match(/mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i);
  return match ? match[1].trim() : '';
}

/**
 * Asserts that the current runtime environment is safe for automated test execution.
 *
 * Rules:
 * 1. If NODE_ENV / IS_PRODUCTION / APP_ENV / VERCEL_ENV indicates production:
 *    - Unless ALLOW_TESTS_ON_PRODUCTION === 'true', execution is strictly HALTED.
 * 2. If MONGO_URI / MONGO_URL points to a non-local database (e.g. MongoDB Atlas CRMatlas)
 *    without an explicit staging/test database name + IS_STAGING=true (or ALLOW_TESTS_ON_PRODUCTION=true):
 *    - Execution is strictly HALTED even if NODE_ENV=development.
 * 3. Returns { safe: true, isStaging: boolean } on success, or throws Error / returns { safe: false }.
 */
function assertSafeTestEnvironment(options = {}) {
  const { throwError = true } = options;

  const isProductionEnv = (
    process.env.NODE_ENV === 'production' ||
    process.env.IS_PRODUCTION === 'true' ||
    process.env.APP_ENV === 'production' ||
    process.env.VERCEL_ENV === 'production'
  );

  const hasExplicitOverride = process.env.ALLOW_TESTS_ON_PRODUCTION === 'true';

  if (isProductionEnv && !hasExplicitOverride) {
    const errorMsg = [
      '======================================================================',
      '🚨 FATAL SECURITY BLOCK: TEST EXECUTION BLOCKED ON PRODUCTION ENVIRONMENT',
      '======================================================================',
      'Standalone test suites cannot be executed against a production environment.',
      'Audit Finding [UM3-123]: Direct test execution on production risks data corruption.',
      '',
      'To run tests safely, connect to a staging or local database environment.',
      'If this is an intentional audit probe, set ALLOW_TESTS_ON_PRODUCTION=true explicitly.',
      '======================================================================',
    ].join('\n');

    console.error(errorMsg);
    if (throwError) {
      const err = new Error('TEST_EXECUTION_BLOCKED_ON_PRODUCTION');
      err.code = 'PRODUCTION_GUARD_TRIGGERED';
      throw err;
    }
    return { safe: false, reason: 'PRODUCTION_ENVIRONMENT' };
  }

  const dbUri = process.env.TEST_MONGO_URI || process.env.MONGO_URI || process.env.MONGO_URL || '';
  const isRemoteDb = Boolean(dbUri && !isLocalMongoUri(dbUri));
  const dbName = extractMongoDbName(dbUri);
  const isExplicitTestDbName = /(test|staging|sandbox|qa|dev)/i.test(dbName);
  const isExplicitRemoteStaging =
    (process.env.IS_STAGING === 'true' || process.env.ALLOW_REMOTE_TEST_DB === 'true') &&
    isExplicitTestDbName;

  if (isRemoteDb && !isExplicitRemoteStaging && !hasExplicitOverride) {
    const errorMsg = [
      '======================================================================',
      '🚨 FATAL SECURITY BLOCK: TEST EXECUTION BLOCKED ON REMOTE/PRODUCTION DB',
      '======================================================================',
      `Database target "${dbName || '(remote cluster)'}" is a non-local database.`,
      'Audit Finding [UM3-123]: Test suites must not create or delete records in production DBs.',
      '',
      'To run tests safely:',
      '  - Point MONGO_URI or TEST_MONGO_URI to local MongoDB (mongodb://127.0.0.1:27017/crm_test), OR',
      '  - Use an isolated staging/test database name (e.g. *_staging or *_test) with IS_STAGING=true.',
      '======================================================================',
    ].join('\n');

    console.error(errorMsg);
    if (throwError) {
      const err = new Error('TEST_EXECUTION_BLOCKED_ON_PRODUCTION_DB');
      err.code = 'PRODUCTION_GUARD_TRIGGERED';
      throw err;
    }
    return { safe: false, reason: 'PRODUCTION_DATABASE_URI' };
  }

  return {
    safe: true,
    isStaging: isStagingEnvironment(),
    environment: process.env.NODE_ENV || 'development',
  };
}

module.exports = {
  assertSafeTestEnvironment,
};
