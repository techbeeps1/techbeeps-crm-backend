/**
 * A5.1 (UM3-035) Automated Verification Test
 *
 * Verifies:
 * 1. handleDeliveryStatusWebhook marks Email 'DELIVERED' ONLY on 'delivered' event (sets deliveredAt).
 * 2. Bounce / failure events ('bounce', 'hard_bounce', 'soft_bounce', 'failed', 'dropped', 'spamreport')
 *    mark Email 'FAILED' with bouncedAt, bounceType, and errorReason.
 * 3. Message-ID matching handles <angle-bracket> variations (e.g. '<abc@host>' vs 'abc@host').
 * 4. Secondary sync updates Appointment.notificationLog and Activity status, and creates a
 *    LogCommunication bounce note once (idempotent on webhook retries).
 * 5. Unauthenticated / invalid webhook secret requests are rejected with 401.
 * 6. appointmentController.js does NOT hardcode 'Delivered' on send (uses 'Sent' / 'Blocked' / 'Failed').
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const Email = require('../models/Email/email');
const Appointment = require('../models/appointmentModel');
const Activity = require('../models/activityModel');
const LogCommunication = require('../models/logCommunication');
const { handleDeliveryStatusWebhook } = require('../controllers/emailController');
const { getAllActivities } = require('../controllers/activityController');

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

async function runTests() {
  console.log('\n=== A5.1 (UM3-035): EMAIL DELIVERY & BOUNCE STATUS VERIFICATION ===\n');

  // Preserve originals to restore after mocked controller tests
  const origEmailFindOne = Email.findOne;
  const origEmailFind = Email.find;
  const origApptUpdateMany = Appointment.updateMany;
  const origActUpdateMany = Activity.updateMany;
  const origActFind = Activity.find;
  const origLogCommCreate = LogCommunication.create;
  const origSecret = process.env.EMAIL_WEBHOOK_SECRET;

  try {
    // 1. Static source assertions: appointmentController never logs 'Delivered' on initial send
    const apptCtrlSrc = fs.readFileSync(
      path.join(__dirname, '..', 'controllers', 'appointmentController.js'),
      'utf8'
    );
    assert.ok(
      !apptCtrlSrc.includes("dispatchRes.success ? 'Delivered'"),
      'appointmentController must not mark notificationLog as Delivered on initial send'
    );
    assert.ok(
      apptCtrlSrc.includes("dispatchRes.success ? 'Sent'"),
      'appointmentController should mark notificationLog as Sent on SMTP handoff'
    );
    console.log('1. [PASS] appointmentController marks initial handoff as Sent (never Delivered).');

    // 2. Auth gate: invalid webhook secret -> 401
    process.env.EMAIL_WEBHOOK_SECRET = 'test-secret-a51';
    {
      const req = {
        headers: { 'x-webhook-secret': 'wrong-secret' },
        query: {},
        body: { emailId: '67c05a32a7cf083dc7f2fbd6', event: 'bounce' },
      };
      const res = createMockRes();
      await handleDeliveryStatusWebhook(req, res);
      assert.strictEqual(res.statusCode, 401, 'Invalid secret must return 401');
      console.log('2. [PASS] Invalid webhook secret rejected with 401.');
    }

    // 3. Confirmed 'delivered' event -> status DELIVERED + Appointment & Activity sync
    let syncedApptUpdates = [];
    let syncedActivityUpdates = [];
    let createdCommLogs = [];

    Appointment.updateMany = async (filter, update) => {
      syncedApptUpdates.push({ filter, update });
      return { modifiedCount: 1 };
    };
    Activity.updateMany = async (filter, update) => {
      syncedActivityUpdates.push({ filter, update });
      return { modifiedCount: 1 };
    };
    LogCommunication.create = async (doc) => {
      createdCommLogs.push(doc);
      return doc;
    };

    {
      const fakeEmailDoc = {
        _id: '67c05a32a7cf083dc7f2fbd1',
        recipient: 'klant@voorbeeld.nl',
        status: 'SENT',
        offer: '67c05a32a7cf083dc7f2fbd9',
        customer: '67c05a32a7cf083dc7f2fbd8',
        deliveryResult: { messageId: '<msg-123@universalmovers.nl>' },
        save: async function () {
          return this;
        },
      };

      let capturedQuery = null;
      Email.findOne = async (q) => {
        capturedQuery = q;
        return fakeEmailDoc;
      };

      const req = {
        headers: { 'x-webhook-secret': 'test-secret-a51' },
        query: {},
        body: { messageId: 'msg-123@universalmovers.nl', event: 'delivered' },
      };
      const res = createMockRes();
      await handleDeliveryStatusWebhook(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.status, 'DELIVERED');
      assert.ok(fakeEmailDoc.deliveredAt instanceof Date, 'deliveredAt must be set');
      assert.ok(
        Array.isArray(capturedQuery['deliveryResult.messageId']?.$in) &&
          capturedQuery['deliveryResult.messageId'].$in.includes('<msg-123@universalmovers.nl>'),
        'messageId query should normalize angle brackets'
      );
      assert.strictEqual(syncedApptUpdates[0].update.$set['notificationLog.$.status'], 'Delivered');
      assert.strictEqual(syncedActivityUpdates[0].update.$set.status, 'delivered');
      assert.strictEqual(createdCommLogs.length, 0, 'Delivered event must not create failure log');
      console.log('3. [PASS] Delivered webhook sets DELIVERED, normalizes messageId, and syncs logs.');
    }

    // 4. Bounce event -> status FAILED + bouncedAt + errorReason + LogCommunication + idempotent retry
    syncedApptUpdates = [];
    syncedActivityUpdates = [];
    createdCommLogs = [];
    {
      const bouncedEmailDoc = {
        _id: '67c05a32a7cf083dc7f2fbd2',
        recipient: 'bounced@invalid-domain.nl',
        status: 'SENT',
        offer: '67c05a32a7cf083dc7f2fbd9',
        customer: '67c05a32a7cf083dc7f2fbd8',
        deliveryResult: { messageId: '<bounce-456@universalmovers.nl>' },
        save: async function () {
          return this;
        },
      };
      Email.findOne = async () => bouncedEmailDoc;

      const req = {
        headers: { 'x-webhook-secret': 'test-secret-a51' },
        query: {},
        body: {
          emailId: '67c05a32a7cf083dc7f2fbd2',
          event: 'hard_bounce',
          reason: '550 5.1.1 User unknown',
        },
      };
      const res = createMockRes();
      await handleDeliveryStatusWebhook(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.status, 'FAILED');
      assert.strictEqual(bouncedEmailDoc.bounceType, 'HARD_BOUNCE');
      assert.strictEqual(bouncedEmailDoc.errorReason, '550 5.1.1 User unknown');
      assert.ok(bouncedEmailDoc.bouncedAt instanceof Date, 'bouncedAt must be set');
      assert.strictEqual(syncedApptUpdates[0].update.$set['notificationLog.$.status'], 'Failed');
      assert.strictEqual(syncedActivityUpdates[0].update.$set.status, 'error');
      assert.strictEqual(createdCommLogs.length, 1, 'First bounce creates 1 LogCommunication entry');

      // Retry same webhook -> must remain idempotent for LogCommunication
      const resRetry = createMockRes();
      await handleDeliveryStatusWebhook(req, resRetry);
      assert.strictEqual(resRetry.statusCode, 200);
      assert.strictEqual(createdCommLogs.length, 1, 'Duplicate bounce webhook must not duplicate LogCommunication');
      console.log('4. [PASS] Bounce webhook marks FAILED, sets errorReason/bouncedAt, syncs logs idempotently.');
    }

    // 5. activityController.getAllActivities attaches emailMeta with bounce status
    {
      Activity.find = () => ({
        sort: () => ({
          lean: async () => [
            { _id: 'act1', title: 'Quotation sent', email: '67c05a32a7cf083dc7f2fbd2', status: 'error' },
          ],
        }),
      });
      Email.find = () => ({
        select: () => ({
          lean: async () => [
            {
              _id: '67c05a32a7cf083dc7f2fbd2',
              status: 'FAILED',
              errorReason: '550 5.1.1 User unknown',
              bounceType: 'HARD_BOUNCE',
            },
          ],
        }),
      });

      const res = createMockRes();
      await getAllActivities({ query: { offer: '67c05a32a7cf083dc7f2fbd9' } }, res);
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body[0].emailMeta.status, 'FAILED');
      assert.strictEqual(res.body[0].emailMeta.errorReason, '550 5.1.1 User unknown');
      console.log('5. [PASS] getAllActivities enriches activities with emailMeta bounce status.');
    }

    console.log('\n=== ALL A5.1 CHECKS PASSED (5/5) ===\n');
  } finally {
    Email.findOne = origEmailFindOne;
    Email.find = origEmailFind;
    Appointment.updateMany = origApptUpdateMany;
    Activity.updateMany = origActUpdateMany;
    Activity.find = origActFind;
    LogCommunication.create = origLogCommCreate;
    if (origSecret === undefined) delete process.env.EMAIL_WEBHOOK_SECRET;
    else process.env.EMAIL_WEBHOOK_SECRET = origSecret;
  }
}

runTests().catch((err) => {
  console.error('A5.1 verification failed:', err);
  process.exit(1);
});
