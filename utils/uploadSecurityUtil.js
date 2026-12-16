const path = require('path');
const crypto = require('crypto');
const User = require('../models/user');

const DOCUMENT_ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.txt',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

const DOCUMENT_ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'text/plain',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const LOGO_ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const LOGO_ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const BLOCKED_EXTENSIONS = new Set([
  '.svg',
  '.html',
  '.htm',
  '.xhtml',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.jsx',
  '.tsx',
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.php',
  '.py',
  '.rb',
  '.pl',
  '.jar',
  '.msi',
  '.vbs',
]);

/**
 * Validates uploaded file extension and MIME type against a strict allow-list.
 */
function validateUploadFile(file, options = {}) {
  const { kind = 'document' } = options;
  if (!file) {
    return { valid: false, message: 'No file provided.' };
  }

  const originalName = String(file.originalname || '').trim();
  const ext = path.extname(originalName).toLowerCase();
  const mime = String(file.mimetype || '').trim().toLowerCase().split(';')[0];

  if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      message: `File type "${ext || 'unknown'}" is not allowed for security reasons.`,
    };
  }

  const allowedExts = kind === 'logo' ? LOGO_ALLOWED_EXTENSIONS : DOCUMENT_ALLOWED_EXTENSIONS;
  const allowedMimes = kind === 'logo' ? LOGO_ALLOWED_MIME_TYPES : DOCUMENT_ALLOWED_MIME_TYPES;

  if (!allowedExts.has(ext)) {
    return {
      valid: false,
      message: `Unsupported file extension "${ext}". Allowed: ${Array.from(allowedExts).join(', ')}`,
    };
  }

  if (!mime || !allowedMimes.has(mime)) {
    return {
      valid: false,
      message: `Unsupported file MIME type "${mime || 'unknown'}".`,
    };
  }

  return { valid: true, ext, mime };
}

/**
 * Produces a traversal-safe, URL-safe R2/S3 object key.
 */
function sanitizeStorageKey(originalname, prefix = 'documents') {
  const safePrefix = String(prefix || 'documents')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toLowerCase() || 'documents';

  const baseName = path.basename(String(originalname || 'file'));
  const rawExt = path.extname(baseName).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const rawStem = path.basename(baseName, path.extname(baseName));
  const safeStem = rawStem
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'file';

  const uniqueToken = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  return `${safePrefix}/${uniqueToken}-${safeStem}${rawExt}`;
}

/**
 * Extracts a safe relative storage key from a Document record, rejecting traversal or raw URLs.
 */
function extractSafeStorageKey(doc) {
  if (!doc) return null;
  const candidates = [doc.name, doc.path];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        const keyPart = parsed.pathname.replace(/^\/+/, '');
        if (keyPart && !keyPart.includes('..') && !keyPart.includes('\\')) {
          return keyPart;
        }
      } catch (_) {
        continue;
      }
      continue;
    }
    const normalized = trimmed.replace(/^\/+/, '');
    if (normalized.includes('..') || normalized.includes('\\')) {
      continue;
    }
    return normalized;
  }
  return null;
}

/**
 * Checks whether the authenticated user is authorized to read/upload/delete a Document.
 * - Admin / Manager: full access.
 * - Staff / Agent: allowed for customer documents if they have Customer/Jobs/Finance/Resources access
 *   (or role Staff/Agent for read/upload), and for employee docs only if it's their own email or they have HRM access.
 */
async function canAccessDocument(user, doc, action = 'read') {
  if (!user) return false;
  const role = String(user.role || '').trim();
  if (role === 'Admin' || role === 'Manager') return true;

  if (!['Staff', 'Agent'].includes(role)) {
    return false;
  }

  const accessList = Array.isArray(user.access) ? user.access : [];
  const isEmployeeDoc = doc?.isEmployee === true || String(doc?.isEmployee || '').toLowerCase() === 'true';

  if (isEmployeeDoc) {
    if (accessList.includes('HRM')) return true;
    let userEmail = user.email ? String(user.email).trim().toLowerCase() : '';
    if (!userEmail && (user.id || user._id || user.userId)) {
      const u = await User.findById(user.id || user._id || user.userId).select('email');
      userEmail = u?.email ? String(u.email).trim().toLowerCase() : '';
    }
    const docEmail = doc?.email ? String(doc.email).trim().toLowerCase() : '';
    return Boolean(userEmail && docEmail && userEmail === docEmail);
  }

  if (action === 'delete') {
    return accessList.includes('Customer') || accessList.includes('HRM') || accessList.includes('Settings');
  }

  return true;
}

module.exports = {
  DOCUMENT_ALLOWED_EXTENSIONS,
  DOCUMENT_ALLOWED_MIME_TYPES,
  LOGO_ALLOWED_EXTENSIONS,
  LOGO_ALLOWED_MIME_TYPES,
  validateUploadFile,
  sanitizeStorageKey,
  extractSafeStorageKey,
  canAccessDocument,
};
