/**
 * Item 18 Automated Verification: No Raw Backend Errors or Stack Traces Returned to Clients
 */

const assert = require('assert');
const express = require('express');
const request = require('supertest');
const fs = require('fs');
const path = require('path');

const {
  errorMiddleware,
  responseErrorSanitizerMiddleware,
  sendSafeError,
} = require('../middlewares/errorMiddleware');
const Invoice = require('../models/invoice');
const invoiceController = require('../controllers/invoiceController');

async function runTests() {
  console.log('\n=== ITEM 18: RAW ERROR & STACK TRACE SANITIZATION VERIFICATION ===\n');

  // 1. Static check: zero `.stack` property leaks in controllers/routes/server
  const invoiceCtrlSrc = fs.readFileSync(
    path.join(__dirname, '..', 'controllers', 'invoiceController.js'),
    'utf8'
  );
  assert.ok(!invoiceCtrlSrc.includes('err.stack') && !invoiceCtrlSrc.includes('error.stack'), 'invoiceController must not expose .stack');
  console.log('1. [PASS] invoiceController.js has zero stack trace leaks.');

  // 2. responseErrorSanitizerMiddleware blocks stack, details, raw Error, and sensitive strings on 500
  const app = express();
  app.use((req, res, next) => {
    req.correlationId = 'CORR-ITEM18-TEST';
    next();
  });
  app.use(responseErrorSanitizerMiddleware);

  app.get('/ok', (req, res) => res.status(200).json({ ok: true, data: 'hello' }));
  app.get('/client-400', (req, res) => res.status(400).json({ error: 'Customer with this email already exists' }));
  app.get('/leaky-400-db', (req, res) => res.status(400).json({ error: 'Cast to ObjectId failed for value "xyz" at path "_id" for model "Customer"' }));
  app.get('/leaky-500-runtime', (req, res) => res.status(500).json({ message: "TypeError: Cannot read properties of undefined (reading '_id')" }));
  app.get('/leaky-500-json', (req, res) => {
    const err = new Error('E11000 duplicate key error collection: CRMatlas.finances at D:\\xampp\\htdocs\\crm\\server.js:10:5');
    return res.status(500).json({
      message: 'Failed: ' + err.message,
      error: err,
      details: 'mongodb+srv://cluster.mongodb.net/db',
      stack: 'Error: boom\n    at Object.<anonymous> (D:\\xampp\\htdocs\\crm\\server.js:10:5)',
    });
  });
  app.get('/leaky-500-send', (req, res) => {
    return res.status(500).send('mongodb+srv://cluster.mongodb.net/prod');
  });
  app.get('/safe-helper', (req, res) => {
    const err = new Error('Cast to ObjectId failed for value "bad"');
    err.name = 'CastError';
    return sendSafeError(res, req, err, 'Fallback');
  });
  app.use(errorMiddleware);

  const okRes = await request(app).get('/ok');
  assert.strictEqual(okRes.status, 200);
  assert.strictEqual(okRes.body.ok, true);

  const badRes = await request(app).get('/client-400');
  assert.strictEqual(badRes.status, 400);
  assert.strictEqual(badRes.body.error, 'Customer with this email already exists');
  console.log('2. [PASS] 200 OK and 400 client validation messages preserved untouched.');

  const leaky400 = await request(app).get('/leaky-400-db');
  assert.strictEqual(leaky400.status, 400);
  assert.ok(!leaky400.body.error.includes('Cast to ObjectId'), '400 must not leak Mongoose CastError internals');

  const leaky500Runtime = await request(app).get('/leaky-500-runtime');
  assert.strictEqual(leaky500Runtime.status, 500);
  assert.ok(!leaky500Runtime.body.message.includes('TypeError'), '500 must not leak raw TypeError runtime details');
  assert.ok(!leaky500Runtime.body.message.includes('Cannot read properties'), '500 must not leak raw property access error');
  console.log('2b. [PASS] 400 DB leak and 500 raw TypeError runtime leak scrubbed safely.');

  const r500 = await request(app).get('/leaky-500-json');
  assert.strictEqual(r500.status, 500);
  assert.strictEqual(r500.body.stack, undefined, 'stack must be stripped');
  assert.strictEqual(r500.body.details, undefined, 'details must be stripped');
  assert.strictEqual(r500.body.correlationId, 'CORR-ITEM18-TEST');
  const s500 = JSON.stringify(r500.body);
  for (const forbidden of ['E11000', 'CRMatlas', 'mongodb+srv://', 'D:\\xampp', 'Object.<anonymous>']) {
    assert.ok(!s500.includes(forbidden), `500 JSON leaked "${forbidden}"`);
  }
  console.log('3. [PASS] responseErrorSanitizerMiddleware strips stack, details, raw Error, and DB/path strings on 500 JSON.');

  const rSend = await request(app).get('/leaky-500-send');
  assert.strictEqual(rSend.status, 500);
  assert.ok(!rSend.text.includes('mongodb+srv://') && !rSend.text.includes('cluster.mongodb.net'));
  console.log('4. [PASS] responseErrorSanitizerMiddleware scrubs sensitive strings on 500 text responses.');

  const rHelper = await request(app).get('/safe-helper');
  assert.strictEqual(rHelper.status, 400);
  assert.strictEqual(rHelper.body.error, 'INVALID_IDENTIFIER');
  assert.strictEqual(rHelper.body.stack, undefined);
  console.log('5. [PASS] sendSafeError maps Mongoose CastError safely without internal details.');

  // 3. invoiceController.invoiceDetail catch block never leaks stack
  const origFindById = Invoice.findById;
  try {
    Invoice.findById = () => {
      const e = new Error('Simulated DB crash');
      e.stack = 'SimulatedStackTrace';
      throw e;
    };
    let capturedStatus = 200;
    let capturedBody = null;
    await invoiceController.invoiceDetail(
      { params: { Id: '67c05a32a7cf083dc7f2fbd6' }, headers: {} },
      {
        status(c) { capturedStatus = c; return this; },
        json(b) { capturedBody = b; return this; },
      }
    );
    assert.strictEqual(capturedStatus, 500);
    assert.strictEqual(capturedBody.stack, undefined);
    assert.strictEqual(capturedBody.error, undefined);
    console.log('6. [PASS] invoiceController.invoiceDetail catch block returns sanitized 500 without stack.');
  } finally {
    Invoice.findById = origFindById;
  }

  console.log('\n=== ALL ITEM 18 ERROR SANITIZATION CHECKS PASSED (6/6) ===\n');
}

runTests().catch((err) => {
  console.error('Item 18 verification failed:', err);
  process.exit(1);
});
