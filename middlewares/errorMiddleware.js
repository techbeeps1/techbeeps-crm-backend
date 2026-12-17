/**
 * Error Sanitization Middleware (Task 19 [UM3-076])
 * Prevents raw database errors (E11000, MongoServerError, collection internals, driver stack traces)
 * from leaking to client responses.
 */

function sanitizeDatabaseError(err) {
  if (!err) {
    return {
      statusCode: 500,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal server error occurred.',
    };
  }

  // 1. Mongo Duplicate Key Error (E11000)
  if (err.code === 11000 || (err.name === 'MongoServerError' && err.code === 11000)) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0] || 'record';
    return {
      statusCode: 409,
      error: 'DUPLICATE_ENTRY',
      message: `A unique ${field} with this identifier already exists. Please use a distinct value.`,
    };
  }

  // 2. Mongoose Cast Error (Invalid ObjectId / Type)
  if (err.name === 'CastError') {
    return {
      statusCode: 400,
      error: 'INVALID_IDENTIFIER',
      message: 'The requested resource identifier is invalid or malformed.',
    };
  }

  // 3. Mongoose Validation Error
  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map(e => ({
      field: e.path,
      message: e.message,
    }));
    return {
      statusCode: 400,
      error: 'VALIDATION_FAILED',
      message: 'One or more required fields failed validation.',
      errors: details,
    };
  }

  // 4. JWT Authentication / Token Errors
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return {
      statusCode: 401,
      error: 'AUTHENTICATION_REQUIRED',
      message: err.name === 'TokenExpiredError'
        ? 'Your session token has expired. Please log in again.'
        : 'Invalid session token provided.',
    };
  }

  // 5. Explicit Client Errors (400 - 499)
  const status = err.statusCode || err.status;
  if (status && status >= 400 && status < 500) {
    let cleanMsg = err.message || 'Client request error';
    if (/mongodb|collection|CRMatlas|index_1|topology/i.test(cleanMsg)) {
      cleanMsg = 'The request could not be processed due to a data constraint conflict.';
    }
    return {
      statusCode: status,
      error: err.name || 'CLIENT_ERROR',
      message: cleanMsg,
    };
  }

  // 6. Generic 500 Internal Server Error (Completely sanitized, zero driver/stack leakage)
  return {
    statusCode: 500,
    error: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected internal server error occurred. Please contact support with your correlation ID.',
  };
}

/**
 * Centralized Express error-handling middleware
 */
function errorMiddleware(err, req, res, next) {
  const correlationId = req.correlationId || req.headers['x-correlation-id'] || null;
  console.error(`[SafeError] [Correlation: ${correlationId}]`, err);

  const { statusCode, error, message, errors } = sanitizeDatabaseError(err);

  const responsePayload = {
    error,
    message,
    correlationId,
  };

  if (errors && errors.length > 0) {
    responsePayload.errors = errors;
  }

  return res.status(statusCode).json(responsePayload);
}

const DB_AND_STACK_LEAK_PATTERN =
  /(mongodb(\+srv)?:\/\/|MONGO_URI|E11000|dup key:|CRMatlas|MongoServerError|MongoNetworkError|MongoTimeoutError|MongoServerSelectionError|MongoBulkWriteError|MongooseError|MongooseServerSelectionError|Cast to ObjectId|buffering timed out|QueryReqWrap|node_modules[\\/]|at\s+[^\s]+\s+\([^)]+:\d+:\d+\)|at\s+[^\s]+:\d+:\d+|[A-Za-z]:\\[^\s]+|\/var\/task\/[^\s]+|\/usr\/src\/[^\s]+)/i;

const RUNTIME_LEAK_PATTERN =
  /(TypeError:|ReferenceError:|SyntaxError:|RangeError:|URIError:|Cannot read propert|Cannot set propert|is not a function|is not defined|ENOENT:|EACCES:|ECONNREFUSED|ETIMEDOUT|ENOTFOUND)/i;

function scrubSensitiveString(text, fallback = 'An unexpected internal server error occurred.', includeRuntimeLeaks = true) {
  if (typeof text !== 'string') return fallback;
  if (DB_AND_STACK_LEAK_PATTERN.test(text)) {
    return fallback;
  }
  if (includeRuntimeLeaks && RUNTIME_LEAK_PATTERN.test(text)) {
    return fallback;
  }
  return text;
}

/**
 * Recursively strips stack traces, raw Error instances, and sensitive internal details
 * from error response objects (status >= 400).
 */
function sanitizeErrorResponsePayload(payload, statusCode = 500, correlationId = null) {
  const isServerErr = statusCode >= 500;
  const genericMsg = 'An unexpected internal server error occurred.';
  const clientSafeMsg = 'The request could not be processed due to invalid data or a constraint conflict.';

  if (payload === null || payload === undefined) {
    return isServerErr ? { error: 'INTERNAL_SERVER_ERROR', message: genericMsg, correlationId } : payload;
  }

  if (payload instanceof Error) {
    const sanitized = sanitizeDatabaseError(payload);
    return {
      success: false,
      error: sanitized.error,
      message: sanitized.message,
      msg: sanitized.message,
      correlationId,
    };
  }

  if (typeof payload === 'string') {
    if (isServerErr) {
      return scrubSensitiveString(payload, genericMsg, true);
    }
    return scrubSensitiveString(payload, clientSafeMsg, false);
  }

  if (typeof payload !== 'object' || Array.isArray(payload)) {
    return payload;
  }

  const clean = { ...payload };
  delete clean.stack;
  if (isServerErr) {
    delete clean.details;
  }

  if (clean.error instanceof Error) {
    const sanitized = sanitizeDatabaseError(clean.error);
    clean.error = sanitized.error;
    if (!clean.message || isServerErr) {
      clean.message = sanitized.message;
    }
  } else if (clean.error && typeof clean.error === 'object') {
    delete clean.error.stack;
    if (isServerErr) {
      clean.error = 'INTERNAL_SERVER_ERROR';
    }
  } else if (typeof clean.error === 'string') {
    clean.error = isServerErr
      ? scrubSensitiveString(clean.error, 'INTERNAL_SERVER_ERROR', true)
      : scrubSensitiveString(clean.error, clientSafeMsg, false);
  }

  if (typeof clean.message === 'string') {
    clean.message = isServerErr
      ? scrubSensitiveString(clean.message, genericMsg, true)
      : scrubSensitiveString(clean.message, clientSafeMsg, false);
  }
  if (typeof clean.msg === 'string') {
    clean.msg = isServerErr
      ? scrubSensitiveString(clean.msg, genericMsg, true)
      : scrubSensitiveString(clean.msg, clientSafeMsg, false);
  }

  if (isServerErr && correlationId && clean.correlationId === undefined) {
    clean.correlationId = correlationId;
  }

  return clean;
}

/**
 * Defense-in-depth middleware: ensures NO route or controller can accidentally leak
 * stack traces, raw Error objects, or database/filesystem internals on error responses.
 */
function responseErrorSanitizerMiddleware(req, res, next) {
  const origJson = res.json.bind(res);
  const origSend = res.send.bind(res);

  res.json = function sanitizedJson(body) {
    if (res.statusCode >= 400) {
      const correlationId = req.correlationId || req.headers?.['x-correlation-id'] || null;
      return origJson(sanitizeErrorResponsePayload(body, res.statusCode, correlationId));
    }
    return origJson(body);
  };

  res.send = function sanitizedSend(body) {
    if (res.statusCode >= 500 && typeof body === 'string') {
      return origSend(scrubSensitiveString(body, 'An unexpected internal server error occurred.', true));
    }
    if (res.statusCode >= 400 && typeof body === 'string') {
      return origSend(scrubSensitiveString(body, 'The request could not be processed due to invalid data or a constraint conflict.', false));
    }
    return origSend(body);
  };

  return next();
}

/**
 * Helper for controller catch blocks: logs full error on server and returns
 * a sanitized client response without stack traces or internal details.
 */
function sendSafeError(res, req, err, fallbackMessage = 'An unexpected internal server error occurred.') {
  const correlationId = req?.correlationId || req?.headers?.['x-correlation-id'] || null;
  console.error(`[SafeError] [Correlation: ${correlationId}]`, err);

  const { statusCode, error, message, errors } = sanitizeDatabaseError(err);
  const finalMessage = statusCode >= 500 && fallbackMessage ? fallbackMessage : message;

  const payload = {
    success: false,
    error,
    message: finalMessage,
    msg: finalMessage,
    correlationId,
  };
  if (errors && errors.length > 0) {
    payload.errors = errors;
  }
  return res.status(statusCode).json(payload);
}

module.exports = {
  sanitizeDatabaseError,
  errorMiddleware,
  sanitizeErrorResponsePayload,
  responseErrorSanitizerMiddleware,
  sendSafeError,
};
