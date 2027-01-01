import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import * as web from '../constants/enums';
import * as status from '../constants/status';
import { happyPath, nextStep } from '../utils/workflow';
import { paymentActions } from '../utils/payments';

/*
 * The web app and the API are separate packages, so shared values are mirrored. These tests
 * load the real API modules (no server, no database) and fail as soon as the two drift.
 */
const require = createRequire(resolve(process.cwd(), 'package.json'));
const api = require('../Backend/src/core/constants/enums.js');
const { BUSINESS_TYPES } = require('../Backend/src/core/config/businessTypes.js');
const { applyPaymentEvent } = require('../Backend/src/modules/payments/payment.rules.js');

const shared = Object.entries(web).filter(([, value]) => typeof value === 'object');

describe('enums shared with the API', () => {
  it.each(shared)('%s matches the API', (name, value) => {
    expect(value).toEqual(api[name]);
  });

  it('are frozen, so a component cannot change them by accident', () => {
    for (const [, value] of shared) expect(Object.isFrozen(value)).toBe(true);
  });
});

describe('display text', () => {
  it.each([
    ['PAYMENT_STATUS_META', web.PAYMENT_STATUS],
    ['PRODUCT_STATUS_META', web.PRODUCT_STATUS],
    ['BUSINESS_STATUS_META', web.BUSINESS_STATUS],
    ['BRANCH_STATUS_META', web.BRANCH_STATUS],
    ['MEMBER_STATUS_META', web.MEMBER_STATUS],
    ['USER_STATUS_META', web.USER_STATUS],
    ['DEFAULT_ORDER_STATUS_META', web.ORDER_STATUS]
  ])('%s has a label for every value', (name, values) => {
    for (const value of Object.values(values)) expect(status[name][value]?.label, value).toBeTruthy();
  });

  it('names every payment method', () => {
    for (const method of Object.values(web.PAYMENT_METHOD)) expect(status.PAYMENT_METHOD_LABEL[method], method).toBeTruthy();
  });
});

describe('payment actions', () => {
  const events = Object.values(web.PAYMENT_EVENT).filter((event) => event !== web.PAYMENT_EVENT.CREATED);

  it.each(Object.values(web.PAYMENT_STATUS))('offers exactly what the API accepts for a %s payment', (current) => {
    const payment = { status: current, amount: 100, refundedAmount: current === web.PAYMENT_STATUS.PARTIALLY_REFUNDED ? 40 : 0 };
    const accepted = events.filter((type) => applyPaymentEvent(payment, { type }).ok);
    expect(paymentActions(current).toSorted()).toEqual(accepted.toSorted());
    for (const action of paymentActions(current)) expect(status.PAYMENT_ACTION_LABEL[action]).toBeTruthy();
  });
});

describe.each(Object.entries(BUSINESS_TYPES))('%s order workflow', (_type, { workflow }) => {
  const { FULFILLMENT_TYPE, ORDER_STATUS } = web;

  it.each(Object.values(FULFILLMENT_TYPE))('leads a new %s order to completion', (fulfillment) => {
    const path = happyPath(workflow, fulfillment);
    expect(path[0]).toBe(ORDER_STATUS.PENDING);
    expect(path.at(-1)).toBe(ORDER_STATUS.COMPLETED);
  });

  it('never suggests a step the API would reject', () => {
    for (const fulfillment of Object.values(FULFILLMENT_TYPE)) {
      for (const [from, allowed] of Object.entries(workflow.transitions)) {
        const next = nextStep(workflow, from, fulfillment);
        if (next) expect(allowed).toContain(next);
        if (fulfillment === FULFILLMENT_TYPE.PICKUP) expect(workflow.deliveryOnly).not.toContain(next);
      }
    }
  });

  it('keeps every status an order can reach on the progress bar', () => {
    for (const { key } of workflow.statuses.filter((item) => item.key !== ORDER_STATUS.CANCELLED)) {
      expect(happyPath(workflow, FULFILLMENT_TYPE.DELIVERY, { status: key })).toContain(key);
    }
  });
});
