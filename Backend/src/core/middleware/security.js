const crypto = require('crypto');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { errors } = require('../http/errors');
const { logger } = require('../logger');

function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}

function accessLog(req, res, next) {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    logger.info(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(1)}ms`, { requestId: req.id });
  });
  next();
}

/**
 * Defense in depth against NoSQL operator injection: rejects any request body or query
 * key that starts with "$" or contains ".", at any depth. Validation schemas already
 * enforce types; this blocks payloads on routes that pass objects through.
 */
function hasDangerousKey(value, depth = 0) {
  if (depth > 10 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((item) => hasDangerousKey(item, depth + 1));
  return Object.keys(value).some(
    (key) => key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || hasDangerousKey(value[key], depth + 1)
  );
}

function rejectOperatorInjection(req, _res, next) {
  if (hasDangerousKey(req.body) || hasDangerousKey(req.query)) {
    return next(errors.badRequest('Request contains forbidden keys.'));
  }
  return next();
}

/** Blocks cross-site form posts to cookie-authenticated endpoints. */
function requireClientHeader(req, _res, next) {
  if (req.get('x-veylora-client') !== 'web') {
    return next(errors.forbidden('Missing client header.', 'CSRF_REJECTED'));
  }
  return next();
}

function limiter({ windowMinutes, limit, keyByEmail = false, enabled = true }) {
  if (!enabled) return (_req, _res, next) => next();
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip || '');
      const email = keyByEmail && typeof req.body?.email === 'string' ? req.body.email.toLowerCase().slice(0, 254) : '';
      return email ? `${ip}:${email}` : ip;
    },
    handler: (_req, _res, next) => next(errors.tooMany())
  });
}

module.exports = { requestId, accessLog, rejectOperatorInjection, requireClientHeader, limiter, hasDangerousKey };
