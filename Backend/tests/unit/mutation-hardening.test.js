/*
 * Tests added after mutation testing (Stryker) showed these behaviours were not pinned
 * down. Each case kills one or more surviving mutants in pricing.js or csv.js.
 */
const { evaluateCoupon, calculateTotals, isWithinSchedule, priceLine } = require('../../src/modules/orders/pricing');
const { escapeCell, parseCsv } = require('../../src/core/utils/csv');

const id = (n) => `64b000000000000000000${String(n).padStart(3, '0')}`;

describe('coupon edge cases', () => {
  const lines = [{ productId: id(1), lineMinor: 100000 }, { productId: id(2), lineMinor: 50000 }];
  const ctx = { lines, subtotalMinor: 150000, customerId: id(50), now: new Date('2026-06-01T00:00:00Z'), customerRedemptions: 0 };
  const base = { active: true, type: 'fixed', value: 100, usedCount: 0, perCustomerLimit: 1, minimumOrderAmount: 0 };

  it('treats null dates and limits as "not set"', () => {
    expect(evaluateCoupon({ ...base, startsAt: null, expiresAt: null, usageLimit: null, productIds: [], customerIds: [] }, ctx)).toEqual({ valid: true, discountMinor: 10000 });
  });

  it('works when targeting arrays are absent', () => {
    expect(evaluateCoupon(base, ctx).valid).toBe(true);
  });

  it('matches any listed customer, not all', () => {
    expect(evaluateCoupon({ ...base, customerIds: [id(77), id(50)] }, ctx).valid).toBe(true);
  });

  it('discounts only the listed products that are in the cart', () => {
    const coupon = { ...base, type: 'percentage', value: 10, productIds: [id(2), id(9)] };
    expect(evaluateCoupon(coupon, ctx)).toEqual({ valid: true, discountMinor: 5000 });
  });

  it('defaults the per-customer limit to one use', () => {
    expect(evaluateCoupon({ ...base, perCustomerLimit: undefined }, { ...ctx, customerRedemptions: 1 }).reason).toBe('already_used');
  });
});

describe('totals edge cases', () => {
  const lines = [{ lineMinor: 10000 }];

  it('accepts a missing or null tax configuration', () => {
    expect(calculateTotals({ lines, tax: null })).toMatchObject({ taxTotal: 0, total: 100, taxInclusive: false });
    expect(calculateTotals({ lines })).toMatchObject({ taxTotal: 0, total: 100 });
  });

  it('reports inclusive tax only when a positive rate applies', () => {
    expect(calculateTotals({ lines, tax: { enabled: true, rate: 0, inclusive: true } })).toMatchObject({ taxInclusive: false, taxRate: 0, taxTotal: 0 });
    expect(calculateTotals({ lines, tax: { enabled: false, rate: 10, inclusive: true } }).taxInclusive).toBe(false);
  });

  it('exposes subtotal and discount separately from the total', () => {
    expect(calculateTotals({ lines: [{ lineMinor: 20000 }], discountMinor: 5000, tax: { enabled: true, rate: 10, inclusive: false } })).toMatchObject({ subtotal: 200, discountTotal: 50, taxTotal: 15, total: 165 });
  });
});

describe('schedule edge cases', () => {
  const at = (iso) => new Date(iso);

  it('treats an empty days list as every day', () => {
    expect(isWithinSchedule({ days: [] }, at('2026-06-03T10:30:00Z'), 'UTC')).toBe(true);
  });

  it('ignores a window with only one bound', () => {
    expect(isWithinSchedule({ startTime: '10:00', endTime: null }, at('2026-06-03T08:00:00Z'), 'UTC')).toBe(true);
    expect(isWithinSchedule({ startTime: null, endTime: '09:00' }, at('2026-06-03T10:00:00Z'), 'UTC')).toBe(true);
  });

  it('uses hours and minutes precisely', () => {
    expect(isWithinSchedule({ startTime: '10:40', endTime: '11:20' }, at('2026-06-03T10:30:00Z'), 'UTC')).toBe(false);
    expect(isWithinSchedule({ startTime: '10:15', endTime: '10:45' }, at('2026-06-03T10:30:00Z'), 'UTC')).toBe(true);
    expect(isWithinSchedule({ startTime: '10:31', endTime: '12:00' }, at('2026-06-03T10:30:00Z'), 'UTC')).toBe(false);
  });

  it('treats an empty window (start equals end) as closed', () => {
    expect(isWithinSchedule({ startTime: '10:30', endTime: '10:30' }, at('2026-06-03T10:30:00Z'), 'UTC')).toBe(false);
  });

  it('includes the start and excludes the end of overnight windows', () => {
    expect(isWithinSchedule({ startTime: '22:00', endTime: '02:00' }, at('2026-06-03T22:00:00Z'), 'UTC')).toBe(true);
    expect(isWithinSchedule({ startTime: '22:00', endTime: '02:00' }, at('2026-06-03T01:59:00Z'), 'UTC')).toBe(true);
    expect(isWithinSchedule({ startTime: '22:00', endTime: '02:00' }, at('2026-06-03T02:00:00Z'), 'UTC')).toBe(false);
    expect(isWithinSchedule({ startTime: '22:00', endTime: '02:00' }, at('2026-06-03T21:59:00Z'), 'UTC')).toBe(false);
  });

  it('handles midnight with a 23-hour clock', () => {
    expect(isWithinSchedule({ startTime: '00:00', endTime: '01:00' }, at('2026-06-03T00:30:00Z'), 'UTC')).toBe(true);
    expect(isWithinSchedule({ startTime: '23:00', endTime: '23:59' }, at('2026-06-03T00:30:00Z'), 'UTC')).toBe(false);
  });

  it('matches days in the business timezone', () => {
    // 2026-06-06 21:30 UTC is Sunday 02:30 in Karachi (UTC+5).
    expect(isWithinSchedule({ days: [0] }, at('2026-06-06T21:30:00Z'), 'Asia/Karachi')).toBe(true);
    expect(isWithinSchedule({ days: [6] }, at('2026-06-06T21:30:00Z'), 'Asia/Karachi')).toBe(false);
  });
});

describe('line pricing edge cases', () => {
  it('treats variants without an active flag as active', () => {
    const product = { price: 100, variants: [{ _id: id(5), name: 'Regular', price: 120 }], optionGroups: [] };
    expect(priceLine(product, { quantity: 1, variantId: id(5) })).toMatchObject({ ok: true, unitPrice: 120 });
  });

  it('defaults maxSelect to one and option price deltas to zero', () => {
    const product = { price: 100, variants: [], optionGroups: [{ name: 'Sauce', options: [{ _id: id(6), name: 'Mint' }, { _id: id(7), name: 'Chilli' }] }] };
    expect(priceLine(product, { quantity: 1, options: [id(6)] })).toMatchObject({ ok: true, unitPrice: 100 });
    expect(priceLine(product, { quantity: 1, options: [id(6), id(7)] })).toMatchObject({ ok: false, reason: 'too_many_options' });
  });
});

describe('csv edge cases', () => {
  it('neutralises tab and carriage-return prefixes and handles undefined', () => {
    expect(escapeCell('\tcmd')).toBe("'\tcmd");
    expect(escapeCell('\rcmd')).toBe(`"'\rcmd"`);
    expect(escapeCell(undefined)).toBe('');
    expect(escapeCell(0)).toBe('0');
    expect(escapeCell(new Date('2026-01-02T03:04:05Z'))).toBe('2026-01-02T03:04:05.000Z');
  });

  it('keeps quotes that appear inside an unquoted field', () => {
    expect(parseCsv('a\n5"inch\n').records).toEqual([{ a: '5"inch' }]);
  });

  it('supports lone CR line endings', () => {
    expect(parseCsv('a,b\r1,2\r3,4').records).toEqual([{ a: '1', b: '2' }, { a: '3', b: '4' }]);
  });

  it('keeps rows with some empty cells and fills missing cells', () => {
    expect(parseCsv('a,b,c\n1,,\n2\n').records).toEqual([{ a: '1', b: '', c: '' }, { a: '2', b: '', c: '' }]);
  });

  it('trims headers and values', () => {
    expect(parseCsv('  name , price \n  Tea , 50 ').records).toEqual([{ name: 'Tea', price: '50' }]);
  });

  it('allows exactly maxRows data rows', () => {
    expect(parseCsv('a\n1\n2', { maxRows: 2 }).records).toHaveLength(2);
    expect(parseCsv('a\n1\n2\n', { maxRows: 2 }).records).toHaveLength(2);
    expect(() => parseCsv('a\n1\n2\n3\n', { maxRows: 2 })).toThrow(/row limit/);
  });

  it('only strips a leading byte-order mark', () => {
    expect(parseCsv('﻿a\nx﻿y').records).toEqual([{ a: 'x﻿y' }]);
  });
});
