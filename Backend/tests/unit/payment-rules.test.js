const { applyPaymentEvent } = require('../../src/modules/payments/payment.rules');
const enums = require('../../src/core/constants/enums');
const { BUSINESS_TYPES } = require('../../src/core/config/businessTypes');
const models = require('../../src/models');

const now = new Date('2026-06-01T10:00:00Z');
const payment = (overrides = {}) => ({ status: 'paid', amount: 1000, refundedAmount: 0, ...overrides });

describe('payment rules: marking paid', () => {
  it.each(['pending', 'failed'])('accepts a %s payment and stamps the time', (status) => {
    expect(applyPaymentEvent(payment({ status }), { type: 'paid', now })).toEqual({ ok: true, set: { status: 'paid', paidAt: now }, eventAmount: 1000 });
  });

  it.each(['paid', 'refunded', 'partially_refunded'])('rejects a %s payment', (status) => {
    expect(applyPaymentEvent(payment({ status }), { type: 'paid' })).toEqual({ ok: false, kind: 'conflict', message: 'Only pending or failed payments can be marked as paid.' });
  });

  it('records the amount staff entered and defaults the timestamp', () => {
    const result = applyPaymentEvent(payment({ status: 'pending' }), { type: 'paid', amount: 400 });
    expect(result.eventAmount).toBe(400);
    expect(result.set.paidAt).toBeInstanceOf(Date);
  });
});

describe('payment rules: marking failed', () => {
  it('only applies to pending payments', () => {
    expect(applyPaymentEvent(payment({ status: 'pending' }), { type: 'failed' })).toEqual({ ok: true, set: { status: 'failed' }, eventAmount: 0 });
    expect(applyPaymentEvent(payment({ status: 'pending' }), { type: 'failed', amount: 25 }).eventAmount).toBe(25);
    for (const status of ['paid', 'failed', 'refunded', 'partially_refunded']) {
      expect(applyPaymentEvent(payment({ status }), { type: 'failed' })).toEqual({ ok: false, kind: 'conflict', message: 'Only pending payments can be marked as failed.' });
    }
  });
});

describe('payment rules: refunds', () => {
  it('refunds the full remaining balance when no amount is given and records the real amount', () => {
    expect(applyPaymentEvent(payment(), { type: 'refund' })).toEqual({ ok: true, set: { refundedAmount: 1000, status: 'refunded' }, eventAmount: 1000 });
    expect(applyPaymentEvent(payment({ status: 'partially_refunded', refundedAmount: 300 }), { type: 'refund' })).toEqual({ ok: true, set: { refundedAmount: 1000, status: 'refunded' }, eventAmount: 700 });
  });

  it('accumulates partial refunds without floating-point drift', () => {
    const first = applyPaymentEvent(payment({ amount: 0.3 }), { type: 'refund', amount: 0.1 });
    expect(first.set).toEqual({ refundedAmount: 0.1, status: 'partially_refunded' });
    const second = applyPaymentEvent(payment({ amount: 0.3, status: 'partially_refunded', refundedAmount: 0.1 }), { type: 'refund', amount: 0.2 });
    expect(second.set).toEqual({ refundedAmount: 0.3, status: 'refunded' });
  });

  it('accepts exactly the balance and rejects one unit more, zero and negatives', () => {
    const partial = payment({ status: 'partially_refunded', refundedAmount: 400 });
    expect(applyPaymentEvent(partial, { type: 'refund', amount: 600 }).ok).toBe(true);
    for (const amount of [600.01, 0, -5]) {
      expect(applyPaymentEvent(partial, { type: 'refund', amount })).toEqual({ ok: false, kind: 'invalid', message: 'Refund amount exceeds the refundable balance.' });
    }
  });

  it('treats a missing refundedAmount (older records) as zero', () => {
    expect(applyPaymentEvent({ status: 'paid', amount: 50 }, { type: 'refund', amount: 20 }).set).toEqual({ refundedAmount: 20, status: 'partially_refunded' });
  });

  it('rejects payments that hold no money', () => {
    for (const status of ['pending', 'failed', 'refunded']) {
      expect(applyPaymentEvent(payment({ status }), { type: 'refund' })).toEqual({ ok: false, kind: 'conflict', message: 'Only paid payments can be refunded.' });
    }
  });
});

describe('payment rules: notes', () => {
  it('never changes the payment', () => {
    expect(applyPaymentEvent(payment(), { type: 'note' })).toEqual({ ok: true, set: {}, eventAmount: 0 });
    expect(applyPaymentEvent(payment(), { type: 'note', amount: 12 })).toEqual({ ok: true, set: {}, eventAmount: 12 });
  });
});

describe('shared enums', () => {
  it('are frozen and have unique values', () => {
    for (const [name, value] of Object.entries(enums)) {
      if (typeof value === 'function') continue;
      expect(Object.isFrozen(value), name).toBe(true);
      const values = Object.values(value);
      expect(new Set(values).size, name).toBe(values.length);
    }
  });

  it('cover every status used by the business workflows', () => {
    const known = new Set(Object.values(enums.ORDER_STATUS));
    for (const [type, { workflow }] of Object.entries(BUSINESS_TYPES)) {
      for (const status of workflow.statuses) {
        expect(known.has(status.key), `${type}: ${status.key}`).toBe(true);
        expect(Boolean(status.terminal), `${type}: ${status.key}`).toBe(enums.isTerminalStatus(status.key));
      }
      const keys = workflow.statuses.map((status) => status.key);
      const referenced = [...Object.keys(workflow.transitions), ...Object.values(workflow.transitions).flat(), ...workflow.commitStockAt, ...workflow.deliveryOnly];
      expect(referenced.filter((key) => !keys.includes(key)), type).toEqual([]);
    }
  });

  it('are the values the models accept', () => {
    expect(models.Order.schema.path('payment.status').enumValues).toEqual(Object.values(enums.PAYMENT_STATUS));
    expect(models.Payment.schema.path('method').enumValues).toEqual(Object.values(enums.PAYMENT_METHOD));
    expect(models.Product.schema.path('status').enumValues).toEqual(Object.values(enums.PRODUCT_STATUS));
    expect(models.Business.schema.path('status').enumValues).toEqual(Object.values(enums.BUSINESS_STATUS));
  });
});
