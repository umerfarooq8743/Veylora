const { priceLine, evaluateCoupon, calculateTotals, isWithinSchedule } = require('../../src/modules/orders/pricing');

const id = (n) => `64b000000000000000000${String(n).padStart(3, '0')}`;
const product = (overrides = {}) => ({ _id: id(1), price: 500, variants: [], optionGroups: [], ...overrides });

describe('priceLine', () => {
  it('uses the catalog price times quantity', () => {
    const line = priceLine(product(), { quantity: 3 });
    expect(line).toMatchObject({ ok: true, unitPrice: 500, lineTotal: 1500, lineMinor: 150000 });
  });

  it.each([0, -1, 1000, 1.5, Number.NaN])('rejects invalid quantity %s', (quantity) => {
    expect(priceLine(product(), { quantity })).toEqual({ ok: false, reason: 'invalid_quantity' });
  });

  it('accepts the boundary quantities 1 and 999', () => {
    expect(priceLine(product(), { quantity: 1 }).ok).toBe(true);
    expect(priceLine(product(), { quantity: 999 }).lineTotal).toBe(499500);
  });

  it('requires a variant when active variants exist and prices by the variant', () => {
    const p = product({ variants: [{ _id: id(2), name: 'Large', price: 800, active: true }, { _id: id(3), name: 'Old', price: 1, active: false }] });
    expect(priceLine(p, { quantity: 1 })).toEqual({ ok: false, reason: 'variant_required' });
    expect(priceLine(p, { quantity: 1, variantId: id(3) })).toEqual({ ok: false, reason: 'variant_required' });
    expect(priceLine(p, { quantity: 2, variantId: id(2) })).toMatchObject({ ok: true, unitPrice: 800, lineTotal: 1600 });
  });

  it('rejects a variant id on a product without variants', () => {
    expect(priceLine(product(), { quantity: 1, variantId: id(9) })).toEqual({ ok: false, reason: 'invalid_variant' });
  });

  it('adds option price deltas and validates option rules', () => {
    const p = product({
      optionGroups: [
        { name: 'Spice', required: true, maxSelect: 1, options: [{ _id: id(10), name: 'Mild', priceDelta: 0 }, { _id: id(11), name: 'Hot', priceDelta: 0 }] },
        { name: 'Extras', required: false, maxSelect: 2, options: [{ _id: id(12), name: 'Cheese', priceDelta: 60.5 }, { _id: id(13), name: 'Egg', priceDelta: 40 }, { _id: id(14), name: 'Naan', priceDelta: 30 }] }
      ]
    });
    expect(priceLine(p, { quantity: 1 })).toMatchObject({ ok: false, reason: 'option_required', group: 'Spice' });
    expect(priceLine(p, { quantity: 1, options: [id(10), id(11)] })).toMatchObject({ ok: false, reason: 'too_many_options' });
    expect(priceLine(p, { quantity: 1, options: [id(10), id(99)] })).toEqual({ ok: false, reason: 'invalid_option' });
    const ok = priceLine(p, { quantity: 2, options: [id(11), id(12), id(13)] });
    expect(ok).toMatchObject({ ok: true, unitPrice: 600.5, lineTotal: 1201 });
    expect(ok.options.map((option) => option.name)).toEqual(['Hot', 'Cheese', 'Egg']);
    expect(priceLine(p, { quantity: 1, options: [id(10), id(12), id(13), id(14)] })).toMatchObject({ ok: false, reason: 'too_many_options', group: 'Extras' });
  });

  it('avoids floating point drift', () => {
    const line = priceLine(product({ price: 0.1 }), { quantity: 3 });
    expect(line.lineTotal).toBe(0.3);
  });
});

describe('evaluateCoupon', () => {
  const lines = [
    { productId: id(1), lineMinor: 100000 },
    { productId: id(2), lineMinor: 50000 }
  ];
  const base = { active: true, type: 'percentage', value: 10, usedCount: 0, usageLimit: null, perCustomerLimit: 1, minimumOrderAmount: 0, productIds: [], customerIds: [] };
  const ctx = { lines, subtotalMinor: 150000, customerId: id(50), now: new Date('2026-06-01T00:00:00Z'), customerRedemptions: 0 };

  it('applies a percentage discount to the subtotal', () => {
    expect(evaluateCoupon(base, ctx)).toEqual({ valid: true, discountMinor: 15000 });
  });

  it('caps percentage discounts with maxDiscount and at 100%', () => {
    expect(evaluateCoupon({ ...base, maxDiscount: 100 }, ctx).discountMinor).toBe(10000);
    expect(evaluateCoupon({ ...base, value: 250 }, ctx).discountMinor).toBe(150000);
  });

  it('never discounts more than the eligible amount for fixed coupons', () => {
    expect(evaluateCoupon({ ...base, type: 'fixed', value: 200 }, ctx).discountMinor).toBe(20000);
    expect(evaluateCoupon({ ...base, type: 'fixed', value: 5000 }, ctx).discountMinor).toBe(150000);
  });

  it('restricts the discount to listed products', () => {
    expect(evaluateCoupon({ ...base, productIds: [id(2)] }, ctx).discountMinor).toBe(5000);
    expect(evaluateCoupon({ ...base, productIds: [id(7)] }, ctx)).toMatchObject({ valid: false, reason: 'no_eligible_items' });
  });

  it.each([
    [{ active: false }, {}, 'inactive'],
    [{ startsAt: '2026-07-01T00:00:00Z' }, {}, 'not_started'],
    [{ expiresAt: '2026-05-31T00:00:00Z' }, {}, 'expired'],
    [{ expiresAt: '2026-06-01T00:00:00Z' }, {}, 'expired'],
    [{ usageLimit: 5, usedCount: 5 }, {}, 'usage_limit_reached'],
    [{}, { customerRedemptions: 1 }, 'already_used'],
    [{ customerIds: [id(77)] }, {}, 'not_eligible'],
    [{ minimumOrderAmount: 1500.01 }, {}, 'minimum_not_met']
  ])('rejects %o / %o as %s', (couponOverrides, ctxOverrides, reason) => {
    expect(evaluateCoupon({ ...base, ...couponOverrides }, { ...ctx, ...ctxOverrides })).toEqual({ valid: false, reason, discountMinor: 0 });
  });

  it('accepts boundary values', () => {
    expect(evaluateCoupon({ ...base, usageLimit: 5, usedCount: 4 }, ctx).valid).toBe(true);
    expect(evaluateCoupon({ ...base, minimumOrderAmount: 1500 }, ctx).valid).toBe(true);
    expect(evaluateCoupon({ ...base, perCustomerLimit: 2 }, { ...ctx, customerRedemptions: 1 }).valid).toBe(true);
    expect(evaluateCoupon({ ...base, customerIds: [id(50)] }, ctx).valid).toBe(true);
    expect(evaluateCoupon({ ...base, startsAt: '2026-06-01T00:00:00Z' }, ctx).valid).toBe(true);
  });

  it('rejects a missing coupon', () => {
    expect(evaluateCoupon(null, ctx)).toMatchObject({ valid: false, reason: 'inactive' });
  });
});

describe('calculateTotals', () => {
  const lines = [{ lineMinor: 100000 }, { lineMinor: 25050 }];

  it('sums lines without tax, discount or delivery', () => {
    expect(calculateTotals({ lines })).toMatchObject({ subtotal: 1250.5, discountTotal: 0, taxTotal: 0, deliveryFee: 0, total: 1250.5 });
  });

  it('applies discount before exclusive tax and adds delivery', () => {
    const totals = calculateTotals({ lines, discountMinor: 25050, tax: { enabled: true, rate: 16, inclusive: false }, deliveryFeeMinor: 15000 });
    expect(totals).toMatchObject({ subtotal: 1250.5, discountTotal: 250.5, taxTotal: 160, deliveryFee: 150, total: 1310, taxInclusive: false, taxRate: 16 });
  });

  it('extracts inclusive tax without adding it', () => {
    const totals = calculateTotals({ lines: [{ lineMinor: 116000 }], tax: { enabled: true, rate: 16, inclusive: true } });
    expect(totals).toMatchObject({ taxTotal: 160, total: 1160, taxInclusive: true });
  });

  it('ignores tax when disabled', () => {
    expect(calculateTotals({ lines, tax: { enabled: false, rate: 16, inclusive: false } }).taxTotal).toBe(0);
  });

  it('caps discount at the subtotal and floors at zero', () => {
    expect(calculateTotals({ lines, discountMinor: 999999999 }).total).toBe(0);
    expect(calculateTotals({ lines, discountMinor: -500 }).discountTotal).toBe(0);
  });

  it('waives delivery at or above the free-delivery threshold', () => {
    expect(calculateTotals({ lines, deliveryFeeMinor: 10000, freeDeliveryThresholdMinor: 125050 }).deliveryFee).toBe(0);
    expect(calculateTotals({ lines, deliveryFeeMinor: 10000, freeDeliveryThresholdMinor: 125051 }).deliveryFee).toBe(100);
    expect(calculateTotals({ lines, deliveryFeeMinor: 10000, freeDeliveryThresholdMinor: 0 }).deliveryFee).toBe(100);
  });

  it('never produces a negative delivery fee or a tax rate above 100', () => {
    expect(calculateTotals({ lines, deliveryFeeMinor: -100 }).deliveryFee).toBe(0);
    expect(calculateTotals({ lines: [{ lineMinor: 10000 }], tax: { enabled: true, rate: 250, inclusive: false } }).taxTotal).toBe(100);
  });
});

describe('isWithinSchedule', () => {
  // 2026-06-03 is a Wednesday (day 3). 10:30 UTC.
  const now = new Date('2026-06-03T10:30:00Z');

  it('is open without a schedule', () => {
    expect(isWithinSchedule(undefined, now)).toBe(true);
    expect(isWithinSchedule({}, now)).toBe(true);
  });

  it('respects days of week', () => {
    expect(isWithinSchedule({ days: [3] }, now, 'UTC')).toBe(true);
    expect(isWithinSchedule({ days: [0, 6] }, now, 'UTC')).toBe(false);
  });

  it('respects time windows, including overnight windows', () => {
    expect(isWithinSchedule({ startTime: '10:00', endTime: '11:00' }, now, 'UTC')).toBe(true);
    expect(isWithinSchedule({ startTime: '10:30', endTime: '11:00' }, now, 'UTC')).toBe(true);
    expect(isWithinSchedule({ startTime: '09:00', endTime: '10:30' }, now, 'UTC')).toBe(false);
    expect(isWithinSchedule({ startTime: '22:00', endTime: '02:00' }, now, 'UTC')).toBe(false);
    expect(isWithinSchedule({ startTime: '22:00', endTime: '11:00' }, now, 'UTC')).toBe(true);
  });

  it('evaluates in the business timezone', () => {
    // 10:30 UTC is 15:30 in Karachi.
    expect(isWithinSchedule({ startTime: '15:00', endTime: '16:00' }, now, 'Asia/Karachi')).toBe(true);
    expect(isWithinSchedule({ startTime: '10:00', endTime: '11:00' }, now, 'Asia/Karachi')).toBe(false);
  });
});
