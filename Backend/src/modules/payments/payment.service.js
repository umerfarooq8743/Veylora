const { Payment, Order } = require('../../models');
const { errors } = require('../../core/http/errors');
const { MANUAL_PAYMENT_METHODS, ORDER_STATUS, PAYMENT_EVENT, PAYMENT_STATUS } = require('../../core/constants/enums');
const { applyPaymentEvent } = require('./payment.rules');

/**
 * Writes a payment change only if nobody changed the payment since it was read, so two
 * simultaneous refunds can never both succeed against the same balance.
 * @returns the updated payment, or null when it changed in the meantime
 */
async function commitChange(payment, { set, event }) {
  const updated = await Payment.findOneAndUpdate(
    {
      _id: payment._id,
      status: payment.status,
      // Records written before refunds existed have no refundedAmount.
      refundedAmount: payment.refundedAmount ? payment.refundedAmount : { $in: [0, null] }
    },
    { $set: set, $push: { events: event } },
    { returnDocument: 'after', runValidators: true }
  );
  if (updated && set.status) await Order.updateOne({ _id: updated.orderId, businessId: updated.businessId }, { 'payment.status': updated.status });
  return updated;
}

/** Staff reconciliation: records a manual payment, failure, refund or note. */
async function recordEvent(businessId, paymentId, { type, amount, reference, note, actorId }) {
  const payment = await Payment.findOne({ _id: paymentId, businessId });
  if (!payment) throw errors.notFound('Payment');
  const change = applyPaymentEvent(payment, { type, amount });
  if (change.ok === false) throw change.kind === 'conflict' ? errors.conflict(change.message) : errors.badRequest(change.message);

  const updated = await commitChange(payment, {
    set: { ...change.set, ...(reference ? { providerReference: reference } : {}) },
    event: { type, amount: change.eventAmount, reference, note, by: actorId }
  });
  if (!updated) throw errors.conflict('This payment was updated by someone else. Refresh and try again.', 'STALE_PAYMENT');
  return { payment: updated, before: { status: payment.status, refundedAmount: payment.refundedAmount } };
}

/**
 * Settles the payment when an order reaches a terminal status: cash is collected on
 * completion, and an unpaid order that is cancelled can no longer be paid.
 */
async function settleForOrder(order, status, actorId) {
  const payment = await Payment.findOne({ orderId: order._id });
  if (!payment || payment.status !== PAYMENT_STATUS.PENDING) return;
  if (status === ORDER_STATUS.CANCELLED) {
    await commitChange(payment, {
      set: { status: PAYMENT_STATUS.FAILED },
      event: { type: PAYMENT_EVENT.FAILED, note: 'Order cancelled before payment', by: actorId }
    });
  } else if (status === ORDER_STATUS.COMPLETED && MANUAL_PAYMENT_METHODS.includes(payment.method)) {
    await commitChange(payment, {
      set: { status: PAYMENT_STATUS.PAID, paidAt: new Date() },
      event: { type: PAYMENT_EVENT.PAID, amount: payment.amount, note: 'Collected on completion', by: actorId }
    });
  }
}

module.exports = { recordEvent, settleForOrder };
