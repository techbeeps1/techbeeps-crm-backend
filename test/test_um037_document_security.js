/**
 * UM3-037 Automated Security Verification:
 * Document Upload Type Allow-list, Key Sanitization, Private Storage & Restricted Signing
 */

const assert = require('assert');
const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const {
  validateUploadFile,
  sanitizeStorageKey,
  extractSafeStorageKey,
  canAccessDocument,
} = require('../utils/uploadSecurityUtil');
const Document = require('../models/document');
const User = require('../models/user');
const uploadDocumentController = require('../controllers/uploadDocumentController');
const uploadDocumentRoutes = require('../routes/uploadDocumentRoutes');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    redirectUrl: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    redirect(url) {
      this.statusCode = 302;
      this.redirectUrl = url;
      return this;
    },
  };
}

async function runTests() {
  console.log('\n=== UM3-037: DOCUMENT UPLOAD & SIGNING SECURITY VERIFICATION ===\n');

  const origDocFindOne = Document.findOne;
  const origDocFindById = Document.findById;
  const origDocFind = Document.find;
  const origUserFindById = User.findById;
  const origJwtSecret = process.env.JWT_SECRET;
  const origR2Bucket = process.env.R2_BUCKET_NAME;
  const origR2Account = process.env.R2_ACCOUNT_ID;
  const origR2Key = process.env.R2_ACCESS_KEY_ID;
  const origR2Secret = process.env.R2_SECRET_ACCESS_KEY;

  try {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-um037-secret';
    process.env.R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || 'test-bucket';
    process.env.R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID || 'testaccount';
    process.env.R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID || 'testkey';
    process.env.R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY || 'testsecret';

    // 1. Type Allow-list Checks
    assert.strictEqual(validateUploadFile({ originalname: 'contract.pdf', mimetype: 'application/pdf' }).valid, true);
    assert.strictEqual(validateUploadFile({ originalname: 'scan.png', mimetype: 'image/png' }).valid, true);
    assert.strictEqual(validateUploadFile({ originalname: 'xss.svg', mimetype: 'image/svg+xml' }).valid, false);
    assert.strictEqual(validateUploadFile({ originalname: 'payload.html', mimetype: 'text/html' }).valid, false);
    assert.strictEqual(validateUploadFile({ originalname: 'evil.js', mimetype: 'application/javascript' }).valid, false);
    assert.strictEqual(validateUploadFile({ originalname: 'spoofed.pdf', mimetype: 'text/html' }).valid, false);
    assert.strictEqual(validateUploadFile({ originalname: 'logo.svg', mimetype: 'image/svg+xml' }, { kind: 'logo' }).valid, false);
    assert.strictEqual(validateUploadFile({ originalname: 'logo.png', mimetype: 'image/png' }, { kind: 'logo' }).valid, true);
    console.log('1. [PASS] Strict extension & MIME allow-list enforces safe document & logo types.');

    // 2. Key Sanitization Checks
    const k1 = sanitizeStorageKey('../../etc/passwd.pdf', 'documents');
    assert.ok(k1.startsWith('documents/') && !k1.includes('..') && k1.endsWith('-passwd.pdf'), `Got: ${k1}`);
    const k2 = sanitizeStorageKey('My Passport #1 (final)?%.pdf', 'documents');
    assert.ok(/^documents\/\d+-[0-9a-f]+-My_Passport_1_final\.pdf$/.test(k2), `Got: ${k2}`);
    assert.strictEqual(extractSafeStorageKey({ name: '../secret/key.pdf' }), null);
    assert.strictEqual(extractSafeStorageKey({ name: 'documents/123-file.pdf' }), 'documents/123-file.pdf');
    console.log('2. [PASS] Storage keys sanitized against traversal & unsafe URL characters.');

    // 3. Restricted Signing: Arbitrary key not backed by Document record -> 404
    Document.findOne = async () => null;
    {
      const req = { params: { filename: 'arbitrary-untracked-file.pdf' }, user: { role: 'Admin' } };
      const res = createMockRes();
      await uploadDocumentController.downloadFile(req, res);
      assert.strictEqual(res.statusCode, 404);
      console.log('3. [PASS] downloadFile rejects arbitrary R2 key not tracked in Document DB (404).');
    }

    // 4. Restricted Signing: Path traversal key -> 400
    {
      const req = { params: { filename: '../private/key.pdf' }, user: { role: 'Admin' } };
      const res = createMockRes();
      await uploadDocumentController.downloadFile(req, res);
      assert.strictEqual(res.statusCode, 400);
      console.log('4. [PASS] downloadFile blocks path traversal key with 400.');
    }

    // 5. Restricted Signing: Staff cannot access another employee's HR document (403)
    const empDocId = new mongoose.Types.ObjectId().toString();
    const otherEmpDoc = {
      _id: empDocId,
      name: 'documents/123-contract.pdf',
      path: 'documents/123-contract.pdf',
      fileName: 'HR_Contract.pdf',
      email: 'other.employee@universalmovers.nl',
      isEmployee: 'true',
    };
    Document.findById = async () => otherEmpDoc;
    User.findById = () => ({
      select: () => ({
        lean: async () => ({ email: 'me.staff@universalmovers.nl', role: 'Staff', access: ['Customer'] }),
      }),
    });

    {
      const req = { params: { id: empDocId }, user: { _id: 'u1', role: 'Staff', access: ['Customer'], email: 'me.staff@universalmovers.nl' } };
      const res = createMockRes();
      await uploadDocumentController.getPresignedUrl(req, res);
      assert.strictEqual(res.statusCode, 403);

      const reqDel = { params: { id: empDocId }, user: { _id: 'u1', role: 'Staff', access: ['Customer'], email: 'me.staff@universalmovers.nl' } };
      const resDel = createMockRes();
      await uploadDocumentController.deleteDocument(reqDel, resDel);
      assert.strictEqual(resDel.statusCode, 403);
      console.log('5. [PASS] Non-HRM Staff blocked from signing/deleting another employee document (403).');
    }

    // 6. Owning employee or Admin CAN generate short-lived presigned URL with attachment disposition
    {
      const reqOwner = { params: { id: empDocId }, user: { _id: 'u2', role: 'Staff', access: [], email: 'other.employee@universalmovers.nl' } };
      const resOwner = createMockRes();
      await uploadDocumentController.getPresignedUrl(reqOwner, resOwner);
      assert.strictEqual(resOwner.statusCode, 200);
      assert.ok(resOwner.body.presignedUrl && resOwner.body.presignedUrl.includes('X-Amz-Signature'));
      assert.ok(resOwner.body.expiresIn <= 3600);
      console.log('6. [PASS] Authorized user receives short-lived presigned URL (TTL <= 3600s).');
    }

    // 7. HTTP Route Integration Check (Unauthenticated 401, Missing scope 400, Blocked .svg upload 400)
    const app = express();
    app.use('/api', uploadDocumentRoutes);
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      const staffId = new mongoose.Types.ObjectId().toString();
      User.findById = () => ({
        select: async () => ({ _id: staffId, role: 'Staff', isActive: true, isRestricted: false }),
      });
      const staffToken = jwt.sign({ _id: staffId, role: 'Staff', access: ['Customer'] }, process.env.JWT_SECRET);

      // Unauthenticated -> 401
      const rUnauth = await fetch(`http://127.0.0.1:${port}/api/documentList?customer=${empDocId}`);
      assert.strictEqual(rUnauth.status, 401);

      // Missing scope -> 400
      const rNoScope = await fetch(`http://127.0.0.1:${port}/api/documentList`, {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      assert.strictEqual(rNoScope.status, 400);

      // Forbidden employee doc list -> 403
      const rForbidList = await fetch(
        `http://127.0.0.1:${port}/api/documentList?email=other@universalmovers.nl&isEmployee=true`,
        { headers: { Authorization: `Bearer ${staffToken}` } }
      );
      assert.strictEqual(rForbidList.status, 403);

      // Unsafe .svg upload -> 400 INVALID_FILE_TYPE
      const boundary = '----TestBoundaryUM037';
      const svgBody =
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="evil.svg"\r\n` +
        `Content-Type: image/svg+xml\r\n\r\n` +
        `<svg onload="alert(1)"></svg>\r\n` +
        `--${boundary}--\r\n`;

      const rSvg = await fetch(`http://127.0.0.1:${port}/api/uploadDocument`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${staffToken}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: svgBody,
      });
      assert.strictEqual(rSvg.status, 400);
      const svgJson = await rSvg.json();
      assert.strictEqual(svgJson.error, 'INVALID_FILE_TYPE');
      console.log('7. [PASS] HTTP route enforces 401 auth, 400 scope, 403 employee isolation, and 400 .svg rejection.');
    } finally {
      server.close();
    }

    console.log('\n=== ALL UM3-037 DOCUMENT SECURITY CHECKS PASSED (7/7) ===\n');
  } finally {
    Document.findOne = origDocFindOne;
    Document.findById = origDocFindById;
    Document.find = origDocFind;
    User.findById = origUserFindById;
    if (origJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = origJwtSecret;
    if (origR2Bucket === undefined) delete process.env.R2_BUCKET_NAME;
    else process.env.R2_BUCKET_NAME = origR2Bucket;
    if (origR2Account === undefined) delete process.env.R2_ACCOUNT_ID;
    else process.env.R2_ACCOUNT_ID = origR2Account;
    if (origR2Key === undefined) delete process.env.R2_ACCESS_KEY_ID;
    else process.env.R2_ACCESS_KEY_ID = origR2Key;
    if (origR2Secret === undefined) delete process.env.R2_SECRET_ACCESS_KEY;
    else process.env.R2_SECRET_ACCESS_KEY = origR2Secret;
  }
}

runTests().catch((err) => {
  console.error('UM3-037 verification failed:', err);
  process.exit(1);
});
