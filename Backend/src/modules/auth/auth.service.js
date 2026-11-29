const bcrypt = require('bcryptjs');
const { User, Session, Membership, AuditLog } = require('../../models');
const { config } = require('../../config/env');
const { errors } = require('../../core/http/errors');
const { sendEmail } = require('../../integrations/email');
const audit = require('../audit/audit.service');
const { signAccessToken, randomToken, hashToken } = require('./tokens');

const RESET_TTL_MS = 30 * 60 * 1000;
const VERIFY_TTL_MS = 48 * 60 * 60 * 1000;
// Used to equalise response time when the email does not exist (prevents user enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-password', 10);

const hashPassword = (password) => bcrypt.hash(password, config.security.bcryptRounds);

async function createSession(user, meta) {
  const secret = randomToken(32);
  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: hashToken(secret),
    userAgent: meta.userAgent,
    ip: meta.ip,
    expiresAt: new Date(Date.now() + config.refreshTokenTtlDays * 24 * 3600 * 1000)
  });
  return {
    session,
    accessToken: signAccessToken({ userId: user._id, sessionId: session._id }),
    refreshToken: `${session._id}.${secret}`
  };
}

async function issueVerification(user) {
  const token = randomToken(32);
  await User.updateOne(
    { _id: user._id },
    { emailVerifyTokenHash: hashToken(token), emailVerifyExpires: new Date(Date.now() + VERIFY_TTL_MS) }
  );
  return sendEmail({
    to: user.email,
    subject: 'Verify your Veylora email',
    text: `Hi ${user.name},\n\nConfirm your email address:\n${config.appUrl}/verify-email?token=${token}\n\nThis link expires in 48 hours.`
  });
}

async function register({ name, email, password }, meta) {
  const existing = await User.exists({ email });
  if (existing) throw errors.conflict('An account with this email already exists.', 'EMAIL_TAKEN');

  // Role is never accepted from the client: every self-registered account is a regular user.
  const user = await User.create({ name, email, password: await hashPassword(password), platformRole: 'user' });
  const ctx = { actorId: user._id, actorName: user.name, actorEmail: user.email, ip: meta.ip, userAgent: meta.userAgent };
  await audit.record(ctx, { action: 'user.registered', resourceType: 'user', resourceId: user._id });

  const verification = await issueVerification(user);
  const tokens = await createSession(user, meta);
  return { user, ...tokens, verificationEmailDelivered: Boolean(verification.delivered) };
}

async function login({ email, password }, meta) {
  const user = await User.findOne({ email }).select('+password +failedLoginCount +lockUntil');
  const ctx = { actorId: user?._id || null, actorName: user?.name || '', actorEmail: email, ip: meta.ip, userAgent: meta.userAgent };

  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    await audit.record(ctx, { action: 'auth.login_failed', resourceType: 'user', metadata: { reason: 'unknown_email' } });
    throw errors.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  if (user.lockUntil && user.lockUntil > new Date()) {
    await audit.record(ctx, { action: 'auth.login_blocked', resourceType: 'user', resourceId: user._id });
    throw errors.tooMany('Too many failed attempts. Try again later or reset your password.');
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    const failed = (user.failedLoginCount || 0) + 1;
    const update = { failedLoginCount: failed };
    if (failed >= config.security.maxFailedLogins) {
      update.lockUntil = new Date(Date.now() + config.security.lockoutMinutes * 60 * 1000);
      update.failedLoginCount = 0;
    }
    await User.updateOne({ _id: user._id }, update);
    await audit.record(ctx, { action: 'auth.login_failed', resourceType: 'user', resourceId: user._id, metadata: { reason: 'bad_password' } });
    throw errors.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  if (user.status !== 'active') {
    await audit.record(ctx, { action: 'auth.login_failed', resourceType: 'user', resourceId: user._id, metadata: { reason: 'disabled' } });
    throw errors.forbidden('This account has been disabled.', 'ACCOUNT_DISABLED');
  }
  if (config.requireEmailVerification && !user.emailVerifiedAt) {
    throw errors.forbidden('Please verify your email address before signing in.', 'EMAIL_NOT_VERIFIED');
  }

  // Transparently upgrade legacy hashes created with a lower cost factor.
  const update = { failedLoginCount: 0, lockUntil: null, lastLoginAt: new Date() };
  if (bcrypt.getRounds(user.password) < config.security.bcryptRounds) {
    update.password = await hashPassword(password);
  }
  await User.updateOne({ _id: user._id }, update);

  const tokens = await createSession(user, meta);
  await audit.record(ctx, { action: 'auth.login', resourceType: 'user', resourceId: user._id, metadata: { sessionId: String(tokens.session._id) } });
  return { user: await User.findById(user._id), ...tokens };
}

/**
 * Rotates the refresh token. Presenting an already-rotated token revokes the session
 * (refresh token reuse detection).
 */
async function refresh(rawToken, meta) {
  const [sessionId, secret] = String(rawToken || '').split('.');
  if (!sessionId || !secret || !/^[a-f\d]{24}$/i.test(sessionId)) throw errors.unauthorized('Session expired.', 'SESSION_INVALID');

  const session = await Session.findById(sessionId).select('+refreshTokenHash +previousTokenHash');
  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    throw errors.unauthorized('Session expired.', 'SESSION_INVALID');
  }

  const presented = hashToken(secret);
  if (presented !== session.refreshTokenHash) {
    if (presented === session.previousTokenHash) {
      session.revokedAt = new Date();
      session.revokedReason = 'refresh_token_reuse';
      await session.save();
      await audit.record(
        { actorId: session.userId, ip: meta.ip, userAgent: meta.userAgent },
        { action: 'auth.refresh_reuse_detected', resourceType: 'session', resourceId: session._id }
      );
    }
    throw errors.unauthorized('Session expired.', 'SESSION_INVALID');
  }

  const user = await User.findById(session.userId);
  if (!user || user.status !== 'active') throw errors.unauthorized('This account is not active.', 'ACCOUNT_INACTIVE');

  const nextSecret = randomToken(32);
  session.previousTokenHash = session.refreshTokenHash;
  session.refreshTokenHash = hashToken(nextSecret);
  session.lastUsedAt = new Date();
  session.ip = meta.ip;
  await session.save();

  return {
    user,
    accessToken: signAccessToken({ userId: user._id, sessionId: session._id }),
    refreshToken: `${session._id}.${nextSecret}`
  };
}

async function revokeSession(userId, sessionId, reason = 'logout') {
  await Session.updateOne({ _id: sessionId, userId, revokedAt: null }, { revokedAt: new Date(), revokedReason: reason });
}

async function revokeAllSessions(userId, { except, reason = 'logout_all' } = {}) {
  const filter = { userId, revokedAt: null };
  if (except) filter._id = { $ne: except };
  await Session.updateMany(filter, { revokedAt: new Date(), revokedReason: reason });
}

async function changePassword(user, { currentPassword, newPassword }, ctx, currentSessionId) {
  const record = await User.findById(user._id).select('+password');
  if (!(await bcrypt.compare(currentPassword, record.password))) {
    throw errors.badRequest('Your current password is incorrect.');
  }
  if (await bcrypt.compare(newPassword, record.password)) {
    throw errors.badRequest('Choose a password you have not used for this account.');
  }
  record.password = await hashPassword(newPassword);
  record.passwordChangedAt = new Date();
  await record.save();
  await revokeAllSessions(user._id, { except: currentSessionId, reason: 'password_changed' });
  await audit.record(ctx, { action: 'auth.password_changed', resourceType: 'user', resourceId: user._id });
}

async function forgotPassword(email, meta) {
  const user = await User.findOne({ email, status: 'active' });
  if (!user) return; // Same response either way to prevent account enumeration.

  const token = randomToken(32);
  await User.updateOne(
    { _id: user._id },
    { resetPasswordTokenHash: hashToken(token), resetPasswordExpires: new Date(Date.now() + RESET_TTL_MS) }
  );
  await sendEmail({
    to: user.email,
    subject: 'Reset your Veylora password',
    text: `Hi ${user.name},\n\nReset your password:\n${config.appUrl}/reset-password?token=${token}&email=${encodeURIComponent(user.email)}\n\nThis link expires in 30 minutes. If you did not request it, ignore this email.`
  });
  await audit.record(
    { actorId: user._id, actorEmail: user.email, ip: meta.ip, userAgent: meta.userAgent },
    { action: 'auth.password_reset_requested', resourceType: 'user', resourceId: user._id }
  );
}

async function resetPassword({ email, token, newPassword }, meta) {
  const user = await User.findOne({
    email,
    resetPasswordTokenHash: hashToken(token),
    resetPasswordExpires: { $gt: new Date() }
  }).select('+resetPasswordTokenHash +resetPasswordExpires');
  if (!user) throw errors.badRequest('This reset link is invalid or has expired.', [{ path: 'token', message: 'Invalid or expired' }]);

  user.password = await hashPassword(newPassword);
  user.passwordChangedAt = new Date();
  user.resetPasswordTokenHash = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();
  await User.updateOne({ _id: user._id }, { failedLoginCount: 0, lockUntil: null });
  await revokeAllSessions(user._id, { reason: 'password_reset' });
  await audit.record(
    { actorId: user._id, actorEmail: user.email, ip: meta.ip, userAgent: meta.userAgent },
    { action: 'auth.password_reset', resourceType: 'user', resourceId: user._id }
  );
}

async function verifyEmail(token) {
  const user = await User.findOneAndUpdate(
    { emailVerifyTokenHash: hashToken(token), emailVerifyExpires: { $gt: new Date() } },
    { $set: { emailVerifiedAt: new Date() }, $unset: { emailVerifyTokenHash: 1, emailVerifyExpires: 1 } },
    { new: true }
  );
  if (!user) throw errors.badRequest('This verification link is invalid or has expired.');
  return user;
}

async function listSessions(userId) {
  return Session.find({ userId, revokedAt: null, expiresAt: { $gt: new Date() } })
    .sort({ lastUsedAt: -1 })
    .select('userAgent ip createdAt lastUsedAt expiresAt')
    .lean();
}

async function loginHistory(userId, limit = 30) {
  return AuditLog.find({ actorId: userId, action: { $regex: /^auth\./ } })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('action ip userAgent createdAt metadata')
    .lean();
}

/** Memberships for the business switcher. */
async function listMemberships(userId) {
  return Membership.find({ userId, status: 'active' })
    .populate('businessId', 'name slug type logoUrl status currency locale timezone')
    .lean();
}

module.exports = {
  register,
  login,
  refresh,
  revokeSession,
  revokeAllSessions,
  changePassword,
  forgotPassword,
  resetPassword,
  verifyEmail,
  issueVerification,
  listSessions,
  loginHistory,
  listMemberships,
  hashPassword
};
