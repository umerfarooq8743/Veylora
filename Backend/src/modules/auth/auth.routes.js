const express = require('express');
const { config } = require('../../config/env');
const { ok, created, noContent } = require('../../core/http/response');
const { errors } = require('../../core/http/errors');
const { validate, z, email, password, requiredText, objectId } = require('../../core/validation');
const { authenticate } = require('../../core/middleware/authenticate');
const { limiter, requireClientHeader } = require('../../core/middleware/security');
const audit = require('../audit/audit.service');
const service = require('./auth.service');
const { Session } = require('../../models');

const REFRESH_COOKIE = 'vl_rt';

function cookieOptions() {
  return {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    path: '/api/auth',
    maxAge: config.refreshTokenTtlDays * 24 * 3600 * 1000
  };
}

const meta = (req) => ({ ip: req.ip || '', userAgent: String(req.get('user-agent') || '').slice(0, 300) });

function sessionResponse(res, { user, accessToken, refreshToken }, extra = {}) {
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions());
  return { user: user.toPublic(), accessToken, ...extra };
}

function buildAuthRouter({ rateLimit = true } = {}) {
  const router = express.Router();

  router.post(
    '/register',
    limiter({ windowMinutes: 60, limit: 20, enabled: rateLimit }),
    validate({ body: z.object({ name: requiredText(120), email, password }) }),
    async (req, res) => {
      const result = await service.register(req.valid.body, meta(req));
      return created(res, sessionResponse(res, result, { verificationEmailDelivered: result.verificationEmailDelivered }));
    }
  );

  router.post(
    '/login',
    limiter({ windowMinutes: 15, limit: 10, keyByEmail: true, enabled: rateLimit }),
    validate({ body: z.object({ email, password: z.string().min(1).max(128) }) }),
    async (req, res) => {
      const result = await service.login(req.valid.body, meta(req));
      return ok(res, sessionResponse(res, result));
    }
  );

  router.post('/refresh', requireClientHeader, async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (!token) throw errors.unauthorized('No active session.', 'SESSION_INVALID');
    try {
      const result = await service.refresh(token, meta(req));
      return ok(res, sessionResponse(res, result));
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(), maxAge: undefined });
      throw error;
    }
  });

  router.post('/logout', requireClientHeader, async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    const [sessionId] = String(token || '').split('.');
    if (sessionId && /^[a-f\d]{24}$/i.test(sessionId)) {
      const session = await Session.findById(sessionId).lean();
      if (session) {
        await service.revokeSession(session.userId, session._id, 'logout');
        await audit.record({ actorId: session.userId, ...meta(req) }, { action: 'auth.logout', resourceType: 'session', resourceId: session._id });
      }
    }
    res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(), maxAge: undefined });
    return noContent(res);
  });

  router.post(
    '/forgot-password',
    limiter({ windowMinutes: 15, limit: 5, keyByEmail: true, enabled: rateLimit }),
    validate({ body: z.object({ email }) }),
    async (req, res) => {
      await service.forgotPassword(req.valid.body.email, meta(req));
      return ok(res, { message: 'If an account exists for this email, a reset link has been issued.' });
    }
  );

  router.post(
    '/reset-password',
    limiter({ windowMinutes: 15, limit: 10, enabled: rateLimit }),
    validate({ body: z.object({ email, token: z.string().min(20).max(200), newPassword: password }) }),
    async (req, res) => {
      await service.resetPassword(req.valid.body, meta(req));
      return ok(res, { message: 'Password updated. Please sign in with your new password.' });
    }
  );

  router.post(
    '/verify-email',
    limiter({ windowMinutes: 15, limit: 20, enabled: rateLimit }),
    validate({ body: z.object({ token: z.string().min(20).max(200) }) }),
    async (req, res) => {
      await service.verifyEmail(req.valid.body.token);
      return ok(res, { verified: true });
    }
  );

  // ----- Authenticated account endpoints -----
  router.use(authenticate);

  router.get('/me', async (req, res) => {
    const memberships = await service.listMemberships(req.user._id);
    return ok(res, { user: req.user.toPublic(), memberships: serializeMemberships(memberships) });
  });

  router.post('/resend-verification', limiter({ windowMinutes: 60, limit: 5, enabled: rateLimit }), async (req, res) => {
    if (req.user.emailVerifiedAt) return ok(res, { alreadyVerified: true });
    const result = await service.issueVerification(req.user);
    return ok(res, { delivered: Boolean(result.delivered) });
  });

  router.post(
    '/change-password',
    validate({ body: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }) }),
    async (req, res) => {
      await service.changePassword(req.user, req.valid.body, audit.contextFromRequest(req), req.session._id);
      return ok(res, { message: 'Password changed. Other sessions were signed out.' });
    }
  );

  router.get('/sessions', async (req, res) => {
    const sessions = await service.listSessions(req.user._id);
    return ok(res, sessions.map((session) => ({ ...session, current: String(session._id) === String(req.session._id) })));
  });

  router.delete('/sessions/:sessionId', validate({ params: z.object({ sessionId: objectId }) }), async (req, res) => {
    await service.revokeSession(req.user._id, req.valid.params.sessionId, 'revoked_by_user');
    await audit.record(audit.contextFromRequest(req), { action: 'auth.session_revoked', resourceType: 'session', resourceId: req.valid.params.sessionId });
    return noContent(res);
  });

  router.post('/sessions/revoke-others', async (req, res) => {
    await service.revokeAllSessions(req.user._id, { except: req.session._id, reason: 'revoked_by_user' });
    await audit.record(audit.contextFromRequest(req), { action: 'auth.sessions_revoked', resourceType: 'session' });
    return noContent(res);
  });

  router.get('/login-history', async (req, res) => ok(res, await service.loginHistory(req.user._id)));

  return router;
}

function serializeMemberships(memberships) {
  return memberships
    .filter((membership) => membership.businessId)
    .map((membership) => ({
      membershipId: membership._id,
      role: membership.role,
      branchIds: membership.branchIds,
      business: membership.businessId
    }));
}

module.exports = { buildAuthRouter, serializeMemberships, REFRESH_COOKIE };
