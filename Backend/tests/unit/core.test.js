const jwt = require('jsonwebtoken');
const { toCsv, parseCsv, escapeCell } = require('../../src/core/utils/csv');
const { buildConfig } = require('../../src/config/env');
const { resolveSettings, sections, mergeDeep } = require('../../src/core/settings/registry');
const { SYSTEM_ROLES, ALL_PERMISSIONS, isValidPermission, ASSIGNABLE_SYSTEM_ROLES } = require('../../src/core/permissions/catalogue');
const { getWorkflow, canTransition, BUSINESS_TYPES } = require('../../src/core/config/businessTypes');
const { hasDangerousKey } = require('../../src/core/middleware/security');
const { signAccessToken, verifyAccessToken, hashToken } = require('../../src/modules/auth/tokens');
const { patchOf, z, password, parseOrThrow } = require('../../src/core/validation');
const { slugify } = require('../../src/core/utils/slug');
const { toMinor, fromMinor, roundMoney } = require('../../src/core/utils/money');

describe('csv', () => {
  it('neutralises spreadsheet formula injection', () => {
    expect(escapeCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(escapeCell('+1')).toBe("'+1");
    expect(escapeCell('-2')).toBe("'-2");
    expect(escapeCell('@SUM')).toBe("'@SUM");
    expect(escapeCell('plain')).toBe('plain');
    expect(escapeCell(null)).toBe('');
  });

  it('round-trips quoted values, commas, quotes and newlines', () => {
    const csv = toCsv([{ label: 'name', value: (r) => r.name }, { label: 'note', value: (r) => r.note }], [{ name: 'A, B', note: 'say "hi"\nthere' }]);
    const parsed = parseCsv(csv);
    expect(parsed.headers).toEqual(['name', 'note']);
    expect(parsed.records).toEqual([{ name: 'A, B', note: 'say "hi"\nthere' }]);
  });

  it('handles CRLF, BOM and blank lines', () => {
    expect(parseCsv('﻿a,b\r\n1,2\r\n\r\n3,4').records).toEqual([{ a: '1', b: '2' }, { a: '3', b: '4' }]);
  });

  it('rejects unterminated quotes and oversized files', () => {
    expect(() => parseCsv('a\n"oops')).toThrow(/unterminated/);
    expect(() => parseCsv('a\n1\n2\n3\n4', { maxRows: 2 })).toThrow(/row limit/);
  });

  it('returns empty results for empty input', () => {
    expect(parseCsv('')).toEqual({ headers: [], records: [] });
  });
});

describe('environment configuration', () => {
  it('requires a strong JWT secret in production', () => {
    expect(() => buildConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
    expect(() => buildConfig({ NODE_ENV: 'production', JWT_SECRET: 'short' })).toThrow(/32 characters/);
    expect(buildConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40) }).cookie.secure).toBe(true);
  });

  it('rejects SameSite=None without secure cookies and invalid values', () => {
    expect(() => buildConfig({ COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    expect(() => buildConfig({ PORT: 'abc' })).toThrow(/Invalid environment/);
  });

  it('parses CORS origins', () => {
    expect(buildConfig({ CORS_ORIGINS: 'https://a.com, https://b.com ,' }).corsOrigins).toEqual(['https://a.com', 'https://b.com']);
  });
});

describe('settings registry', () => {
  it('provides defaults and type-specific labels', () => {
    const settings = resolveSettings({ type: 'grocery', settings: {} });
    expect(settings.advanced.labels.product).toBe('Product');
    expect(resolveSettings({ type: 'home_chef' }).advanced.labels.product).toBe('Dish');
    expect(settings.financial.paymentMethods).toEqual(['cod']);
  });

  it('merges stored partial sections onto defaults', () => {
    const settings = resolveSettings({ type: 'retail', settings: { inventory: { allowNegativeStock: true } } });
    expect(settings.inventory).toMatchObject({ allowNegativeStock: true, restockOnCancel: true });
  });

  it('falls back to defaults when a stored section is invalid', () => {
    const settings = resolveSettings({ type: 'retail', settings: { delivery: { defaultFee: -5 } } });
    expect(settings.delivery.defaultFee).toBe(0);
  });

  it('validates sections', () => {
    expect(sections.checkout.schema.safeParse({ allowDelivery: false, allowPickup: false, allowOrderNotes: true }).success).toBe(false);
    expect(sections.advanced.schema.safeParse({ labels: { product: 'A', products: 'B', category: 'C' }, featureFlags: {}, customFields: [
      { key: 'dup', label: 'A', type: 'text', required: false, options: [] },
      { key: 'dup', label: 'B', type: 'text', required: false, options: [] }
    ] }).success).toBe(false);
  });

  it('deep merges without mutating inputs', () => {
    const base = { a: { b: 1, c: 2 } };
    expect(mergeDeep(base, { a: { c: 3 } })).toEqual({ a: { b: 1, c: 3 } });
    expect(base.a.c).toBe(2);
    expect(mergeDeep({ list: [1, 2] }, { list: [3] })).toEqual({ list: [3] });
  });
});

describe('permission catalogue', () => {
  it('gives the owner every permission and nobody unknown permissions', () => {
    expect(SYSTEM_ROLES.owner.permissions).toEqual(ALL_PERMISSIONS);
    for (const role of Object.values(SYSTEM_ROLES)) {
      expect(role.permissions.every(isValidPermission)).toBe(true);
    }
  });

  it('keeps least privilege for staff roles', () => {
    expect(SYSTEM_ROLES.admin.permissions).not.toContain('roles.manage');
    expect(SYSTEM_ROLES.chef.permissions).toContain('products.update_own');
    expect(SYSTEM_ROLES.chef.permissions).not.toContain('products.update');
    expect(SYSTEM_ROLES.delivery.permissions).not.toContain('orders.read');
    expect(ASSIGNABLE_SYSTEM_ROLES).not.toContain('owner');
    expect(isValidPermission('__proto__')).toBe(false);
  });
});

describe('workflows', () => {
  it('validates food transitions', () => {
    const workflow = getWorkflow({ type: 'home_chef' });
    expect(canTransition(workflow, 'pending', 'confirmed')).toBe(true);
    expect(canTransition(workflow, 'pending', 'completed')).toBe(false);
    expect(canTransition(workflow, 'completed', 'cancelled')).toBe(false);
    expect(canTransition(workflow, 'nope', 'confirmed')).toBe(false);
  });

  it('every transition target is a declared status', () => {
    for (const type of Object.values(BUSINESS_TYPES)) {
      const keys = new Set(type.workflow.statuses.map((status) => status.key));
      for (const [from, targets] of Object.entries(type.workflow.transitions)) {
        expect(keys.has(from)).toBe(true);
        targets.forEach((target) => expect(keys.has(target)).toBe(true));
      }
    }
  });

  it('falls back to the generic type', () => {
    expect(getWorkflow({ type: 'unknown' })).toBe(BUSINESS_TYPES.other.workflow);
  });
});

describe('security helpers', () => {
  it('detects operator injection keys at any depth', () => {
    expect(hasDangerousKey({ email: { $gt: '' } })).toBe(true);
    expect(hasDangerousKey({ a: [{ b: { 'x.y': 1 } }] })).toBe(true);
    expect(hasDangerousKey(JSON.parse('{"__proto__":{"admin":true}}'))).toBe(true);
    expect(hasDangerousKey({ email: 'a@b.c', nested: { ok: [1, 2] } })).toBe(false);
    expect(hasDangerousKey(null)).toBe(false);
  });
});

describe('tokens', () => {
  it('signs and verifies access tokens with issuer and audience', () => {
    const token = signAccessToken({ userId: 'u1', sessionId: 's1' });
    expect(verifyAccessToken(token)).toMatchObject({ sub: 'u1', sid: 's1' });
  });

  it('rejects tokens signed with another secret, algorithm none, or expired', () => {
    const forged = jwt.sign({ sid: 's1' }, 'wrong-secret', { subject: 'u1', issuer: 'veylora-api', audience: 'veylora-web' });
    expect(() => verifyAccessToken(forged)).toThrow();
    const unsigned = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'u1', sid: 's1' })).toString('base64url')}.`;
    expect(() => verifyAccessToken(unsigned)).toThrow();
    const expired = jwt.sign({ sid: 's1', exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET, { subject: 'u1', issuer: 'veylora-api', audience: 'veylora-web' });
    expect(() => verifyAccessToken(expired)).toThrow(/expired/);
  });

  it('hashes tokens deterministically', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).not.toBe(hashToken('abd'));
  });
});

describe('validation helpers', () => {
  it('patchOf strips defaults so partial updates do not overwrite fields', () => {
    const schema = patchOf({ name: z.string().default('x'), count: z.number().default(1) });
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ count: 2 })).toEqual({ count: 2 });
  });

  it('enforces password policy', () => {
    expect(password.safeParse('short1').success).toBe(false);
    expect(password.safeParse('onlyletters').success).toBe(false);
    expect(password.safeParse('12345678').success).toBe(false);
    expect(password.safeParse('Passw0rd').success).toBe(true);
  });

  it('parseOrThrow raises a 422 AppError', () => {
    expect(() => parseOrThrow(z.object({ a: z.string() }), {})).toThrow(expect.objectContaining({ status: 422 }));
  });
});

describe('small utilities', () => {
  it('slugifies safely', () => {
    expect(slugify('  Chicken Biryani!! (Large) ')).toBe('chicken-biryani-large');
    expect(slugify('Crème brûlée')).toBe('creme-brulee');
    expect(slugify('***')).toBe('item');
  });

  it('converts money without drift', () => {
    expect(toMinor(19.99)).toBe(1999);
    expect(fromMinor(1999)).toBe(19.99);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(toMinor(undefined)).toBe(0);
  });
});
