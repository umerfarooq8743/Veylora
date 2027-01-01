const express = require('express');
const mongoose = require('mongoose');
const { Payment } = require('../../models');
const { ok } = require('../../core/http/response');
const { validate, z, objectId, pagination, money, trimmed } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const { paginate, parseSort } = require('../../core/utils/pagination');
const { toMinor, fromMinor } = require('../../core/utils/money');
const { providerStatus } = require('../../integrations/payments');
const audit = require('../audit/audit.service');
const bus = require('../../core/events/bus');
const { PAYMENT_EVENT, PAYMENT_METHOD, PAYMENT_STATUS, REFUNDABLE_PAYMENT_STATUSES, valuesOf } = require('../../core/constants/enums');
const payments = require('./payment.service');

const router = express.Router({ mergeParams: true });
router.use(requireModule('payments'));

router.get(
  '/',
  requirePermission('payments.read'),
  validate({
    query: pagination.extend({
      status: z.enum(valuesOf(PAYMENT_STATUS)).optional(),
      method: z.enum(valuesOf(PAYMENT_METHOD)).optional(),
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
    Payment.aggregate([{ $match: { ...match, status: { $in: REFUNDABLE_PAYMENT_STATUSES } } }, { $group: { _id: '$method', count: { $sum: 1 }, amount: { $sum: '$amount' } } }])
  ]);
  const collected = byStatus.filter((row) => [...REFUNDABLE_PAYMENT_STATUSES, PAYMENT_STATUS.REFUNDED].includes(row._id)).reduce((sum, row) => sum + row.amount, 0);
  const refunded = byStatus.reduce((sum, row) => sum + row.refunded, 0);
  return ok(res, {
    currency: req.tenant.business.currency,
    byStatus,
    byMethod,
    collected: fromMinor(toMinor(collected)),
    refunded: fromMinor(toMinor(refunded)),
    net: fromMinor(toMinor(collected) - toMinor(refunded)),
    outstanding: fromMinor(toMinor(byStatus.find((row) => row._id === PAYMENT_STATUS.PENDING)?.amount || 0)),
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
      type: z.enum([PAYMENT_EVENT.PAID, PAYMENT_EVENT.FAILED, PAYMENT_EVENT.REFUND, PAYMENT_EVENT.NOTE]),
      amount: money.optional(),
      reference: trimmed(120).default(''),
      note: trimmed(300).default('')
    })
  }),
  async (req, res) => {
    const { type, amount, reference } = req.valid.body;
    const { payment, before } = await payments.recordEvent(req.tenant.businessId, req.valid.params.paymentId, { ...req.valid.body, actorId: req.user._id });

    await audit.record(audit.contextFromRequest(req), {
      action: `payment.${type === PAYMENT_EVENT.REFUND ? 'refunded' : type === PAYMENT_EVENT.NOTE ? 'noted' : type}`,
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
