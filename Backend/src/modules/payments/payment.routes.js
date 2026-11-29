const express = require('express');
const mongoose = require('mongoose');
const { Payment, Order } = require('../../models');
const { ok } = require('../../core/http/response');
const { errors } = require('../../core/http/errors');
const { validate, z, objectId, pagination, money, trimmed } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const { paginate, parseSort } = require('../../core/utils/pagination');
const { toMinor, fromMinor } = require('../../core/utils/money');
const { providerStatus } = require('../../integrations/payments');
const audit = require('../audit/audit.service');
const bus = require('../../core/events/bus');

const router = express.Router({ mergeParams: true });
router.use(requireModule('payments'));

router.get(
  '/',
  requirePermission('payments.read'),
  validate({
    query: pagination.extend({
      status: z.enum(['pending', 'paid', 'failed', 'refunded', 'partially_refunded']).optional(),
      method: z.enum(['cod', 'cash', 'card']).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional()
    })
  }),
  async (req, res) => {
    const { page, limit, sort, status, method, from, to, q } = req.valid.query;
    const filter = { businessId: req.tenant.businessId };
    if (status) filter.status = status;
    if (method) filter.method = method;
    if (q) filter.reference = { $regex: `^${q.replace(/[^A-Za-z0-9-]/g, '')}`, $options: 'i' };
    if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    const result = await paginate(Payment, filter, {
      page,
      limit,
      sort: parseSort(sort, ['createdAt', 'amount', 'status']),
      populate: [{ path: 'customerId', select: 'name email' }]
    });
    return ok(res, result.items, result.meta);
  }
);

router.get('/summary', requirePermission('payments.read'), validate({ query: z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }) }), async (req, res) => {
  const match = { businessId: new mongoose.Types.ObjectId(String(req.tenant.businessId)) };
  const { from, to } = req.valid.query;
  if (from || to) match.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  const [byStatus, byMethod] = await Promise.all([
    Payment.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' }, refunded: { $sum: '$refundedAmount' } } }]),
    Payment.aggregate([{ $match: { ...match, status: { $in: ['paid', 'partially_refunded'] } } }, { $group: { _id: '$method', count: { $sum: 1 }, amount: { $sum: '$amount' } } }])
  ]);
  const collected = byStatus.filter((row) => ['paid', 'partially_refunded', 'refunded'].includes(row._id)).reduce((sum, row) => sum + row.amount, 0);
  const refunded = byStatus.reduce((sum, row) => sum + row.refunded, 0);
  return ok(res, {
    currency: req.tenant.business.currency,
    byStatus,
    byMethod,
    collected: fromMinor(toMinor(collected)),
    refunded: fromMinor(toMinor(refunded)),
    net: fromMinor(toMinor(collected) - toMinor(refunded)),
    outstanding: fromMinor(toMinor(byStatus.find((row) => row._id === 'pending')?.amount || 0)),
    providers: providerStatus()
  });
});

/** Staff reconciliation: record a manual payment, failure or refund. */
router.post(
  '/:paymentId/events',
  requirePermission('payments.update'),
  validate({
    params: z.object({ paymentId: objectId }),
    body: z.object({
      type: z.enum(['paid', 'failed', 'refund', 'note']),
      amount: money.optional(),
      reference: trimmed(120).default(''),
      note: trimmed(300).default('')
    })
  }),
  async (req, res) => {
    const payment = await Payment.findOne({ _id: req.valid.params.paymentId, businessId: req.tenant.businessId });
    if (!payment) throw errors.notFound('Payment');
    const { type, amount, reference, note } = req.valid.body;
    const before = { status: payment.status, refundedAmount: payment.refundedAmount };

    if (type === 'paid') {
      if (payment.status !== 'pending' && payment.status !== 'failed') throw errors.conflict('Only pending or failed payments can be marked as paid.');
      payment.status = 'paid';
      payment.paidAt = new Date();
    } else if (type === 'failed') {
      if (payment.status !== 'pending') throw errors.conflict('Only pending payments can be marked as failed.');
      payment.status = 'failed';
    } else if (type === 'refund') {
      if (!['paid', 'partially_refunded'].includes(payment.status)) throw errors.conflict('Only paid payments can be refunded.');
      const refundMinor = toMinor(amount ?? payment.amount - payment.refundedAmount);
      const remainingMinor = toMinor(payment.amount) - toMinor(payment.refundedAmount);
      if (refundMinor <= 0 || refundMinor > remainingMinor) throw errors.badRequest('Refund amount exceeds the refundable balance.');
      payment.refundedAmount = fromMinor(toMinor(payment.refundedAmount) + refundMinor);
      payment.status = toMinor(payment.refundedAmount) >= toMinor(payment.amount) ? 'refunded' : 'partially_refunded';
    }
    if (reference) payment.providerReference = reference;
    payment.events.push({ type, amount: amount ?? (type === 'paid' ? payment.amount : 0), reference, note, by: req.user._id });
    await payment.save();
    await Order.updateOne({ _id: payment.orderId, businessId: req.tenant.businessId }, { 'payment.status': payment.status });

    await audit.record(audit.contextFromRequest(req), {
      action: `payment.${type === 'refund' ? 'refunded' : type === 'note' ? 'noted' : type}`,
      resourceType: 'payment',
      resourceId: payment._id,
      before,
      after: { status: payment.status, refundedAmount: payment.refundedAmount },
      metadata: { orderId: payment.orderId, amount, reference }
    });
    bus.emit('payment.updated', { paymentId: payment._id, businessId: req.tenant.businessId, status: payment.status });
    return ok(res, payment);
  }
);

module.exports = router;
