const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;

// Known breached / commonly leaked 12+ char passwords (lowercase for case-insensitive check)
const BREACHED_PASSWORDS = new Set([
  '123456789012',
  '1234567890123',
  '12345678901234',
  'password1234',
  'password12345',
  'password123456',
  'qwerty123456',
  'qwertyuiop12',
  'qwertyuiopas',
  'admin1234567',
  'administrator',
  'welcome12345',
  'letmein12345',
  'iloveyou1234',
  'changeme1234',
  'universalmovers',
  'universal123',
  'aaaaaaaaaaaa',
  '000000000000',
  '111111111111',
]);

/**
 * Validates a password against the CRM security policy (X-03):
 * - Minimum 12 characters
 * - Maximum at least 64 characters (128 allowed)
 * - Rejects known breached/trivial passwords
 */
function validatePasswordPolicy(password, context = {}) {
  if (typeof password !== 'string') {
    return { valid: false, message: 'Password must be a valid string.' };
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    };
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      message: `Password must not exceed ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }

  const normalized = password.trim().toLowerCase();
  if (BREACHED_PASSWORDS.has(normalized) || /^(.)\1+$/.test(password)) {
    return {
      valid: false,
      message: 'This password is too common or has appeared in known data breaches. Please choose a stronger password.',
    };
  }

  if (context.email && typeof context.email === 'string') {
    const localPart = context.email.split('@')[0]?.trim().toLowerCase();
    if (localPart && localPart.length >= 4 && normalized.includes(localPart)) {
      return {
        valid: false,
        message: 'Password must not contain your email address.',
      };
    }
  }

  return { valid: true };
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  BREACHED_PASSWORDS,
  validatePasswordPolicy,
};
