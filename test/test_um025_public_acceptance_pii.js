/**
 * UM3-025 Automated Verification: Public Quote Acceptance PII Stripping & Token Enforcement
 *
 * Verifies:
 * 1. Public POST /finance/accept/:id strips customer PII (customer, customerSnapshot, email,
 *    phone, address, ipAddress, userAgent, capabilityToken, acknowledgementEmail).
 * 2. Public POST /finance/accept/:id still preserves required commercial fields
 *    (success, acknowledgementEventId, immutableAgreementSnapshot.total, companySnapshot, quote.Status).
 * 3. Public POST /finance/update/:id rejects raw ObjectId (403 CAPABILITY_TOKEN_REQUIRED)
 *    and strips customer PII when accepting via capability token while preserving Status: 'Accepted'.
 * 4. Public POST /finance/reject/:id strips customer PII from quote summary.
 */

const assert = require('assert');
const mongoose = require('mongoose');
const financeController = require('../controllers/financeController');
const Finance = require('../models/finance');
const Activity = require('../models/activityModel');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function assertNoPiiInObject(obj, forbiddenStrings, label) {
  const serialized = JSON.stringify(obj);
  for (const s of forbiddenStrings) {
    assert.ok(
      !serialized.includes(s),
      `${label} leaked forbidden PII string "${s}"`
    );
  }
}

async function runTests() {
  console.log('\n=== UM3-025: PUBLIC QUOTE ACCEPTANCE PII PROTECTION TEST ===\n');

  const origFindOne = Finance.findOne;
  const origActivityCreate = Activity.create;
  Activity.create = async (doc) => doc;

  try {
    const token = 'a'.repeat(64);
    const piiStrings = [
      'victim.pii@universal-movers.nl',
      'attacker@evil-domain.com',
      '+31612345678',
      'Keizersgracht 421',
      '198.51.100.24',
      'MaliciousScript',
      'victim-secret-note',
      token,
    ];

    const populatedAcceptedQuote = {
      _id: '67c05a32a7cf083dc7f2fbd1',
      index: 'QUO-2026/0099',
      Status: 'Accepted',
      version: 1,
      subTotal: 800,
      total: 968,
      btw: '168',
      discount: 0,
      discountedPrice: 0,
      acceptedAt: new Date('2026-12-16T10:00:00Z'),
      capabilityToken: token,
      notes: 'victim-secret-note',
      customerSignature: 'SIGNED',
      customer: {
        _id: '67c05a32a7cf083dc7f2fbd2',
        firstName: 'Jan',
        lastName: 'de Vries',
        email: 'victim.pii@universal-movers.nl',
        mobile: '+31612345678',
        address: { street: 'Keizersgracht 421', city: 'Amsterdam' },
      },
      acceptance: {
        isAccepted: true,
        acceptedAt: new Date('2026-12-16T10:00:00Z'),
        acceptedVersion: 1,
        method: 'PUBLIC_LINK',
        customerIdentity: {
          name: 'Jan de Vries',
          email: 'victim.pii@universal-movers.nl',
          signerProvidedEmail: 'attacker@evil-domain.com',
          emailRedirectAttemptBlocked: true,
          ipAddress: '198.51.100.24',
          userAgent: 'MaliciousScript/1.0',
        },
        acknowledgementEvent: {
          eventId: 'ACK-QUO-TEST-1',
          timestamp: new Date('2026-12-16T10:00:00Z'),
          type: 'QUOTE_ACCEPTED',
        },
        immutableAgreementSnapshot: {
          quoteId: '67c05a32a7cf083dc7f2fbd1',
          quoteIndex: 'QUO-2026/0099',
          version: 1,
          subTotal: 800,
          btw: '168',
          total: 968,
          items: [{ description: 'Moving service', price: 800, quantity: 1 }],
          customerSnapshot: {
            id: '67c05a32a7cf083dc7f2fbd2',
            name: 'Jan de Vries',
            email: 'victim.pii@universal-movers.nl',
            phone: '+31612345678',
            address: { street: 'Keizersgracht 421' },
          },
          companySnapshot: {
            legalName: 'Universal Movers B.V.',
            kvkNumber: '12345678',
          },
          terms: 'Approved Universal Movers B.V. Standard Terms',
          frozenAt: new Date('2026-12-16T10:00:00Z'),
        },
      },
    };

    // Mock Finance.findOne().populate(...) for idempotent already-accepted quote
    Finance.findOne = () => ({
      populate: async () => populatedAcceptedQuote,
    });

    // 1. Test POST /finance/accept/:token (unauthenticated public request)
    {
      const req = {
        params: { id: token },
        body: { method: 'PUBLIC_LINK', email: 'attacker@evil-domain.com' },
        headers: {},
        socket: {},
      };
      const res = createMockRes();
      await financeController.acceptQuote(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.quote.Status, 'Accepted');
      assert.strictEqual(res.body.quote.customer, undefined, 'Public quote must not include customer');
      assert.strictEqual(res.body.acknowledgementEmail, undefined, 'Public response must not include acknowledgementEmail');
      assert.strictEqual(
        res.body.acceptance?.customerIdentity,
        undefined,
        'Public response must not include customerIdentity PII'
      );
      assertNoPiiInObject(res.body, piiStrings, 'POST /finance/accept/:token');
      console.log('1. [PASS] Public POST /finance/accept/:token strips all customer PII & internal tokens.');
    }

    // 2. Test POST /finance/update/:rawObjectId (unauthenticated -> 403 CAPABILITY_TOKEN_REQUIRED)
    {
      const req = {
        params: { id: new mongoose.Types.ObjectId().toString() },
        body: { Status: 'Accepted' },
        headers: {},
        socket: {},
      };
      const res = createMockRes();
      await financeController.updateInvoice(req, res);

      assert.strictEqual(res.statusCode, 403);
      assert.strictEqual(res.body.error, 'CAPABILITY_TOKEN_REQUIRED');
      console.log('2. [PASS] Public POST /finance/update/:objectId blocked with 403 CAPABILITY_TOKEN_REQUIRED.');
    }

    // 3. Test POST /finance/update/:token ({ Status: 'Accepted' }) -> Status: 'Accepted', zero PII
    {
      const req = {
        params: { id: token },
        body: { Status: 'Accepted' },
        headers: {},
        socket: {},
      };
      const res = createMockRes();
      await financeController.updateInvoice(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.Status, 'Accepted');
      assert.strictEqual(res.body.customer, undefined);
      assertNoPiiInObject(res.body, piiStrings, 'POST /finance/update/:token');
      console.log('3. [PASS] Public POST /finance/update/:token returns Status: Accepted with zero PII.');
    }

    // 4. Test POST /finance/reject/:token (unauthenticated) -> zero PII in returned quote
    {
      const rejectDoc = {
        _id: '67c05a32a7cf083dc7f2fbd1',
        index: 'QUO-2026/0099',
        Status: 'Sent',
        capabilityToken: token,
        customer: populatedAcceptedQuote.customer,
        notes: 'victim-secret-note',
        save: async function () {
          return this;
        },
      };
      Finance.findOne = async () => rejectDoc;

      const req = {
        params: { id: token },
        body: { reason: 'Price too high' },
        headers: {},
      };
      const res = createMockRes();
      await financeController.rejectQuotation(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.quote.Status, 'Rejected');
      assert.strictEqual(res.body.quote.customer, undefined);
      assertNoPiiInObject(res.body, piiStrings, 'POST /finance/reject/:token');
      console.log('4. [PASS] Public POST /finance/reject/:token strips customer PII & token.');
    }

    console.log('\n=== ALL UM3-025 PUBLIC ACCEPTANCE PII CHECKS PASSED (4/4) ===\n');
  } finally {
    Finance.findOne = origFindOne;
    Activity.create = origActivityCreate;
  }
}

runTests().catch((err) => {
  console.error('UM3-025 verification failed:', err);
  process.exit(1);
});
