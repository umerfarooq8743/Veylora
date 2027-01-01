const jwt = require('jsonwebtoken');
const h = require('../helpers');
const { User, Session, AuditLog } = require('../../src/models');
const { hashToken } = require('../../src/modules/auth/tokens');

const CLIENT = { 'X-Veylora-Client': 'web' };
const refreshCookie = (res) => res.headers['set-cookie']?.find((cookie) => cookie.startsWith('vl_rt='))?.split(';')[0];

beforeAll(h.connect);
afterAll(h.disconnect);
beforeEach(h.reset);

describe('registration', () => {
  it('creates a regular user and ignores any client-supplied role', async () => {
    const res = await h.api().post('/api/auth/register').send({ name: 'Eve', email: 'eve@example.com', password: 'Passw0rd!', role: 'admin', platformRole: 'super_admin' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.platformRole).toBe('user');
    expect(res.body.data.accessToken).toBeTypeOf('string');
    expect(res.body.data.user.password).toBeUndefined();
    const stored = await User.findOne({ email: 'eve@example.com' }).select('+password').lean();
    expect(stored.platformRole).toBe('user');
    expect(stored.password).toMatch(/^\$2[aby]\$/);
    expect(refreshCookie(res)).toBeDefined();
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/);
  });

  it('rejects duplicate emails, weak passwords and malformed input with field errors', async () => {
    await h.registerUser({ email: 'dup@example.com' });
    expect((await h.api().post('/api/auth/register').send({ name: 'X', email: 'DUP@example.com', password: 'Passw0rd!' })).status).toBe(409);
    const weak = await h.api().post('/api/auth/register').send({ name: 'X', email: 'x@example.com', password: 'short' });
    expect(weak.status).toBe(422);
    expect(weak.body.error.details[0].path).toBe('password');
    expect((await h.api().post('/api/auth/register').send({})).status).toBe(422);
  });
});

describe('login and lockout', () => {
  it('logs in with valid credentials and records login history', async () => {
    const user = await h.registerUser({ email: 'login@example.com' });
    const res = await h.api().post('/api/auth/login').send({ email: 'LOGIN@example.com', password: user.password });
    expect(res.status).toBe(200);
    const history = await h.api().get('/api/auth/login-history').set(h.auth(res.body.data.accessToken));
    expect(history.body.data.map((entry) => entry.action)).toContain('auth.login');
  });

  it('returns the same error for unknown email and wrong password', async () => {
    await h.registerUser({ email: 'known@example.com' });
    const unknown = await h.api().post('/api/auth/login').send({ email: 'nobody@example.com', password: 'Passw0rd!' });
    const wrong = await h.api().post('/api/auth/login').send({ email: 'known@example.com', password: 'Wrong0000' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.error).toEqual(wrong.body.error);
  });

  it('locks the account after repeated failures', async () => {
    const user = await h.registerUser({ email: 'lock@example.com' });
    for (let i = 0; i < 5; i += 1) {
      await h.api().post('/api/auth/login').send({ email: 'lock@example.com', password: 'Wrong0000' });
    }
    const locked = await h.api().post('/api/auth/login').send({ email: 'lock@example.com', password: user.password });
    expect(locked.status).toBe(429);
    expect(await AuditLog.countDocuments({ action: 'auth.login_failed' })).toBe(5);
  });

  it('rejects NoSQL operator injection in credentials', async () => {
    await h.registerUser({ email: 'victim@example.com' });
    const res = await h.api().post('/api/auth/login').send({ email: { $gt: '' }, password: { $gt: '' } });
    expect(res.status).toBe(400);
  });

  it('blocks disabled accounts', async () => {
    const user = await h.registerUser({ email: 'disabled@example.com' });
    await User.updateOne({ email: 'disabled@example.com' }, { status: 'disabled' });
    expect((await h.api().post('/api/auth/login').send({ email: 'disabled@example.com', password: user.password })).status).toBe(403);
    expect((await h.api().get('/api/auth/me').set(h.auth(user.token))).status).toBe(401);
  });
});

describe('tokens and sessions', () => {
  it('rejects missing, malformed, forged and expired access tokens', async () => {
    const user = await h.registerUser();
    expect((await h.api().get('/api/auth/me')).status).toBe(401);
    expect((await h.api().get('/api/auth/me').set('Authorization', 'Bearer not-a-jwt')).status).toBe(401);
    const forged = jwt.sign({ sid: '64b000000000000000000001' }, 'attacker-secret', { subject: String(user.user._id), issuer: 'veylora-api', audience: 'veylora-web' });
    expect((await h.api().get('/api/auth/me').set(h.auth(forged))).status).toBe(401);
    const payload = jwt.decode(user.token);
    const expired = jwt.sign({ sid: payload.sid, exp: Math.floor(Date.now() / 1000) - 5 }, process.env.JWT_SECRET, { subject: payload.sub, issuer: 'veylora-api', audience: 'veylora-web' });
    const res = await h.api().get('/api/auth/me').set(h.auth(expired));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('stays signed in when a reload loses the new refresh token', async () => {
    const user = await h.registerUser();
    const first = refreshCookie({ headers: { 'set-cookie': user.cookie } });
    const refresh = (cookie) => h.api().post('/api/auth/refresh').set('Cookie', cookie).set(CLIENT);
    expect((await refresh(first)).status).toBe(200);
    expect((await refresh(first)).status).toBe(200);
    const last = await refresh(first);
    expect(last.status).toBe(200);
    expect((await refresh(refreshCookie(last))).status).toBe(200);
  });

  it('accepts refreshes from several tabs at the same moment', async () => {
    const user = await h.registerUser();
    const first = refreshCookie({ headers: { 'set-cookie': user.cookie } });
    const results = await Promise.all(Array.from({ length: 4 }, () => h.api().post('/api/auth/refresh').set('Cookie', first).set(CLIENT)));
    expect(results.map((res) => res.status)).toEqual([200, 200, 200, 200]);
    for (const res of results) expect((await h.api().get('/api/auth/me').set(h.auth(res.body.data.accessToken))).status).toBe(200);
  });

  it('a retry does not extend the grace period', async () => {
    const user = await h.registerUser();
    const first = refreshCookie({ headers: { 'set-cookie': user.cookie } });
    const refresh = (cookie) => h.api().post('/api/auth/refresh').set('Cookie', cookie).set(CLIENT);
    await refresh(first);
    const startedAt = new Date(Date.now() - 9_000);
    await Session.updateMany({}, { rotatedAt: startedAt });
    expect((await refresh(first)).status).toBe(200);
    expect((await Session.findOne().lean()).rotatedAt).toEqual(startedAt);
  });

  it('rotates refresh tokens and revokes the session on reuse', async () => {
    const user = await h.registerUser();
    const first = user.cookie.find((cookie) => cookie.startsWith('vl_rt=')).split(';')[0];
    const rotated = await h.api().post('/api/auth/refresh').set('Cookie', first).set(CLIENT);
    expect(rotated.status).toBe(200);
    const second = refreshCookie(rotated);
    expect(second).not.toBe(first);

    await Session.updateMany({}, { rotatedAt: new Date(Date.now() - 11_000) });
    const reuse = await h.api().post('/api/auth/refresh').set('Cookie', first).set(CLIENT);
    expect(reuse.status).toBe(401);
    // The whole session is revoked, so even the newest token stops working.
    expect((await h.api().post('/api/auth/refresh').set('Cookie', second).set(CLIENT)).status).toBe(401);
    expect((await h.api().get('/api/auth/me').set(h.auth(rotated.body.data.accessToken))).status).toBe(401);
  });

  it('requires the client header on cookie endpoints (CSRF protection)', async () => {
    const user = await h.registerUser();
    const cookie = user.cookie.find((item) => item.startsWith('vl_rt=')).split(';')[0];
    const res = await h.api().post('/api/auth/refresh').set('Cookie', cookie);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_REJECTED');
  });

  it('logout invalidates the access token immediately', async () => {
    const user = await h.registerUser();
    const cookie = user.cookie.find((item) => item.startsWith('vl_rt=')).split(';')[0];
    expect((await h.api().get('/api/auth/me').set(h.auth(user.token))).status).toBe(200);
    expect((await h.api().post('/api/auth/logout').set('Cookie', cookie).set(CLIENT)).status).toBe(204);
    expect((await h.api().get('/api/auth/me').set(h.auth(user.token))).status).toBe(401);
  });

  it('changing the password revokes other sessions but keeps the current one', async () => {
    const user = await h.registerUser({ email: 'change@example.com' });
    const other = await h.api().post('/api/auth/login').send({ email: 'change@example.com', password: user.password });
    const res = await h.api().post('/api/auth/change-password').set(h.auth(user.token)).send({ currentPassword: user.password, newPassword: 'N3wPassword!' });
    expect(res.status).toBe(200);
    expect((await h.api().get('/api/auth/me').set(h.auth(other.body.data.accessToken))).status).toBe(401);
    expect((await h.api().get('/api/auth/me').set(h.auth(user.token))).status).toBe(200);
    expect((await h.api().post('/api/auth/change-password').set(h.auth(user.token)).send({ currentPassword: 'wrong-one1', newPassword: 'An0therPass' })).status).toBe(400);
  });

  it('lists and revokes sessions', async () => {
    const user = await h.registerUser({ email: 'sessions@example.com' });
    const other = await h.api().post('/api/auth/login').send({ email: 'sessions@example.com', password: user.password });
    const list = await h.api().get('/api/auth/sessions').set(h.auth(user.token));
    expect(list.body.data).toHaveLength(2);
    const target = list.body.data.find((session) => !session.current);
    expect((await h.api().delete(`/api/auth/sessions/${target._id}`).set(h.auth(user.token))).status).toBe(204);
    expect((await h.api().get('/api/auth/me').set(h.auth(other.body.data.accessToken))).status).toBe(401);
  });
});

describe('password reset', () => {
  it('uses single-use, expiring, hashed tokens and does not reveal accounts', async () => {
    const user = await h.registerUser({ email: 'reset@example.com' });
    const unknown = await h.api().post('/api/auth/forgot-password').send({ email: 'ghost@example.com' });
    const known = await h.api().post('/api/auth/forgot-password').send({ email: 'reset@example.com' });
    expect(unknown.status).toBe(200);
    expect(known.body).toEqual(unknown.body);

    // Plant a known token (the real one is only delivered by email).
    const token = 'k'.repeat(43);
    await User.updateOne({ email: 'reset@example.com' }, { resetPasswordTokenHash: hashToken(token), resetPasswordExpires: new Date(Date.now() + 60_000) });
    const stored = await User.findOne({ email: 'reset@example.com' }).select('+resetPasswordTokenHash').lean();
    expect(stored.resetPasswordTokenHash).not.toBe(token);

    const ok = await h.api().post('/api/auth/reset-password').send({ email: 'reset@example.com', token, newPassword: 'Br4ndNewPass' });
    expect(ok.status).toBe(200);
    expect((await h.api().post('/api/auth/reset-password').send({ email: 'reset@example.com', token, newPassword: 'Br4ndNewPass2' })).status).toBe(400);
    expect((await h.api().get('/api/auth/me').set(h.auth(user.token))).status).toBe(401);
    expect((await h.api().post('/api/auth/login').send({ email: 'reset@example.com', password: 'Br4ndNewPass' })).status).toBe(200);
  });

  it('rejects expired reset tokens', async () => {
    await h.registerUser({ email: 'expired@example.com' });
    const token = 'e'.repeat(43);
    await User.updateOne({ email: 'expired@example.com' }, { resetPasswordTokenHash: hashToken(token), resetPasswordExpires: new Date(Date.now() - 1000) });
    expect((await h.api().post('/api/auth/reset-password').send({ email: 'expired@example.com', token, newPassword: 'Br4ndNewPass' })).status).toBe(400);
  });
});

describe('error handling and headers', () => {
  it('uses the standard envelope without internal details', async () => {
    const res = await h.api().get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'ROUTE_NOT_FOUND' } });
    expect(JSON.stringify(res.body)).not.toMatch(/stack|node_modules/);
    const bad = await h.api().post('/api/auth/login').set('Content-Type', 'application/json').send('{"broken"');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_JSON');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await h.api().get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('does not grant CORS to unknown origins', async () => {
    const allowed = await h.api().get('/api/health').set('Origin', 'http://localhost:5173');
    const denied = await h.api().get('/api/health').set('Origin', 'https://evil.example');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects oversized bodies', async () => {
    const res = await h.api().post('/api/auth/login').send({ email: 'a@b.co', password: 'x'.repeat(1_100_000) });
    expect(res.status).toBe(413);
  });
});

describe('rate limiting', () => {
  it('limits repeated login attempts when enabled', async () => {
    const { createApp } = require('../../src/app');
    const request = require('supertest');
    const limited = createApp({ rateLimit: true });
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await request(limited).post('/api/auth/login').send({ email: 'rl@example.com', password: 'Wrong0000' });
    }
    expect(last.status).toBe(429);
    expect(last.body.error.code).toBe('RATE_LIMITED');
  });
});
