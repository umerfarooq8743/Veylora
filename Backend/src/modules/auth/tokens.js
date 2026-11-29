const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { config } = require('../../config/env');

const ALGORITHM = 'HS256';

function signAccessToken({ userId, sessionId }) {
  return jwt.sign({ sid: String(sessionId) }, config.jwt.secret, {
    algorithm: ALGORITHM,
    subject: String(userId),
    expiresIn: config.jwt.accessTtl,
    issuer: config.jwt.issuer,
    audience: config.jwt.audience
  });
}

/** Throws on invalid signature, wrong algorithm/issuer/audience or expiry. */
function verifyAccessToken(token) {
  return jwt.verify(token, config.jwt.secret, {
    algorithms: [ALGORITHM],
    issuer: config.jwt.issuer,
    audience: config.jwt.audience
  });
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

module.exports = { signAccessToken, verifyAccessToken, randomToken, hashToken, ALGORITHM };
