import { PAYMENT_EVENT, PAYMENT_STATUS, REFUNDABLE_PAYMENT_STATUSES } from '../constants/enums';

/**
 * What staff may record for a payment in this status, most likely action first. The API
 * applies the same rules (Backend payment.rules.js); the contract test compares the two.
 * @param {string} status
 * @returns {string[]}
 */
export function paymentActions(status) {
  const actions = [];
  if (status === PAYMENT_STATUS.PENDING || status === PAYMENT_STATUS.FAILED) actions.push(PAYMENT_EVENT.PAID);
  if (status === PAYMENT_STATUS.PENDING) actions.push(PAYMENT_EVENT.FAILED);
  if (REFUNDABLE_PAYMENT_STATUSES.includes(status)) actions.push(PAYMENT_EVENT.REFUND);
  return [...actions, PAYMENT_EVENT.NOTE];
}
