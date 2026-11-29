const { User, Session } = require('../../models');
const { verifyAccessToken } = require('../../modules/auth/tokens');
const { errors } = require('../http/errors');

function readBearer(req) {
  const header = req.get('authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

/**
 * Verifies the access token AND re-checks the session and user in the database, so
 * logout, session revocation and account disabling take effect immediately.
 * Authorization data always comes from the database, never from client storage.
 */
async function resolveUser(token) {
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (error) {
    throw errors.unauthorized(
      error.name === 'TokenExpiredError' ? 'Your session has expired.' : 'Invalid access token.',
      error.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN'
    );
  }

  const [session, user] = await Promise.all([
    Session.findById(payload.sid).lean(),
    User.findById(payload.sub)
  ]);

  if (!session || session.revokedAt || session.expiresAt <= new Date() || String(session.userId) !== String(payload.sub)) {
    throw errors.unauthorized('Your session is no longer valid.', 'SESSION_INVALID');
  }
  if (!user || user.status !== 'active') {
    throw errors.unauthorized('This account is not active.', 'ACCOUNT_INACTIVE');
  }
  // Password changes/resets revoke the affected sessions, so the session check above
  // already invalidates their access tokens while the session that made the change survives.
  return { user, session };
}

async function authenticate(req, _res, next) {
  const token = readBearer(req);
  if (!token) return next(errors.unauthorized());
  const { user, session } = await resolveUser(token);
  req.user = user;
  req.session = session;
  return next();
}

async function optionalAuthenticate(req, _res, next) {
  const token = readBearer(req);
  if (!token) return next();
  try {
    const { user, session } = await resolveUser(token);
    req.user = user;
    req.session = session;
  } catch {
    // Anonymous access is allowed on these routes; an invalid token is simply ignored.
  }
  return next();
}

function requirePlatformAdmin(req, _res, next) {
  if (req.user?.platformRole !== 'super_admin') {
    return next(errors.forbidden('Platform administrator access is required.'));
  }
  return next();
}

module.exports = { authenticate, optionalAuthenticate, requirePlatformAdmin };
