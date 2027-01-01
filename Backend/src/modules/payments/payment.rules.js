const { toMinor, fromMinor } = require('../../core/utils/money');
const { PAYMENT_EVENT, PAYMENT_STATUS, REFUNDABLE_PAYMENT_STATUSES } = require('../../core/constants/enums');

/*
 * Pure payment state machine. No database access, so every rule is unit-tested and
 * mutation-tested. Amounts are compared in integer minor units.
 */

/**
 * @typedef {object} PaymentState
 * @property {string} status
 * @property {number} amount
 * @property {number} [refundedAmount]
 *
 * @typedef {{ ok: false, kind: 'conflict' | 'invalid', message: string }} PaymentRejection
 * @typedef {{ ok: true, set: { status?: string, paidAt?: Date, refundedAmount?: number }, eventAmount: number }} PaymentChange
 */

/** @param {'conflict' | 'invalid'} kind @param {string} message @returns {PaymentRejection} */
const reject = (kind, message) => ({ ok: false, kind, message });

/**
 * Decides what a staff-recorded event does to a payment.
 * @param {PaymentState} payment
 * @param {{ type: string, amount?: number, now?: Date }} event
 * @returns {PaymentRejection | PaymentChange}
 */
function applyPaymentEvent(payment, { type, amount, now = new Date() }) {
  if (type === PAYMENT_EVENT.PAID) {
    if (payment.status !== PAYMENT_STATUS.PENDING && payment.status !== PAYMENT_STATUS.FAILED) {
      return reject('conflict', 'Only pending or failed payments can be marked as paid.');
    }
    return { ok: true, set: { status: PAYMENT_STATUS.PAID, paidAt: now }, eventAmount: amount ?? payment.amount };
  }

  if (type === PAYMENT_EVENT.FAILED) {
    if (payment.status !== PAYMENT_STATUS.PENDING) return reject('conflict', 'Only pending payments can be marked as failed.');
    return { ok: true, set: { status: PAYMENT_STATUS.FAILED }, eventAmount: amount ?? 0 };
  }

  if (type === PAYMENT_EVENT.REFUND) {
    if (!REFUNDABLE_PAYMENT_STATUSES.includes(payment.status)) return reject('conflict', 'Only paid payments can be refunded.');
    const totalMinor = toMinor(payment.amount);
    const refundedMinor = toMinor(payment.refundedAmount);
    const remainingMinor = totalMinor - refundedMinor;
    const refundMinor = amount === undefined ? remainingMinor : toMinor(amount);
    if (refundMinor <= 0 || refundMinor > remainingMinor) return reject('invalid', 'Refund amount exceeds the refundable balance.');
    const nextMinor = refundedMinor + refundMinor;
    return {
      ok: true,
      set: {
        refundedAmount: fromMinor(nextMinor),
        status: nextMinor === totalMinor ? PAYMENT_STATUS.REFUNDED : PAYMENT_STATUS.PARTIALLY_REFUNDED
      },
      eventAmount: fromMinor(refundMinor)
    };
  }

  return { ok: true, set: {}, eventAmount: amount ?? 0 };
}

module.exports = { applyPaymentEvent };
