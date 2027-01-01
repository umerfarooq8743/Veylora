const express = require('express');
const { ok } = require('../../core/http/response');
const { validate, z, objectId, pagination, trimmed } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const { toCsv } = require('../../core/utils/csv');
const { Order } = require('../../models');
const audit = require('../audit/audit.service');
const service = require('./order.service');
const { FULFILLMENT_TYPE, PAYMENT_STATUS, valuesOf } = require('../../core/constants/enums');

const router = express.Router({ mergeParams: true });
const idParams = z.object({ orderId: objectId });
const ctx = (req) => audit.contextFromRequest(req);
const canView = requirePermission('orders.read', 'delivery.read');

const listQuery = pagination.extend({
  status: z.string().trim().max(200).regex(/^[a-z_,]+$/).optional(),
  branchId: objectId.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  paymentStatus: z.enum(valuesOf(PAYMENT_STATUS)).optional(),
  fulfillmentType: z.enum(valuesOf(FULFILLMENT_TYPE)).optional(),
  assignedTo: z.union([objectId, z.literal('me')]).optional(),
  customerId: objectId.optional()
});

router.use(requireModule('orders'));

router.get('/', canView, validate({ query: listQuery }), async (req, res) => {
  const result = await service.list(req.tenant, req.user._id, req.valid.query);
  return ok(res, result.items, result.meta);
});

router.get('/export', requirePermission('orders.export'), validate({ query: listQuery.omit({ page: true, limit: true }) }), async (req, res) => {
  const { items } = await service.list(req.tenant, req.user._id, { ...req.valid.query, page: 1, limit: 20_000 });
  const csv = toCsv(
    [
      { label: 'Order', value: (o) => o.orderNumber },
      { label: 'Date', value: (o) => o.createdAt },
      { label: 'Status', value: (o) => o.status },
      { label: 'Customer', value: (o) => o.customer?.name },
      { label: 'Phone', value: (o) => o.customer?.phone },
      { label: 'Branch', value: (o) => o.branchId?.name },
      { label: 'Fulfillment', value: (o) => o.fulfillment?.type },
      { label: 'Items', value: (o) => o.items.map((item) => `${item.quantity}x ${item.name}`).join('; ') },
      { label: 'Subtotal', value: (o) => o.pricing.subtotal },
      { label: 'Discount', value: (o) => o.pricing.discountTotal },
      { label: 'Tax', value: (o) => o.pricing.taxTotal },
      { label: 'Delivery', value: (o) => o.pricing.deliveryFee },
      { label: 'Total', value: (o) => o.pricing.total },
      { label: 'Currency', value: (o) => o.pricing.currency },
      { label: 'Payment', value: (o) => `${o.payment.method}/${o.payment.status}` }
    ],
    items
  );
  await audit.record(ctx(req), { action: 'order.exported', resourceType: 'order', metadata: { count: items.length } });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`);
  return res.send(csv);
});

router.get('/delivery-staff', requirePermission('delivery.manage', 'orders.edit'), async (req, res) => ok(res, await service.deliveryStaff(req.tenant)));

router.get('/status-counts', canView, async (req, res) => {
  const rows = await Order.aggregate([
    { $match: service.visibilityFilter(req.tenant, req.user._id) },
    { $group: { _id: '$status', count: { $sum: 1 } } }
  ]);
  return ok(res, Object.fromEntries(rows.map((row) => [row._id, row.count])));
});

router.get('/:orderId', canView, validate({ params: idParams }), async (req, res) => ok(res, await service.get(req.tenant, req.user._id, req.valid.params.orderId)));

router.get('/:orderId/invoice', canView, validate({ params: idParams }), async (req, res) =>
  ok(res, await service.invoice(req.tenant, req.user._id, req.valid.params.orderId))
);

router.post(
  '/:orderId/status',
  requirePermission('orders.update_status', 'orders.cancel', 'delivery.update'),
  validate({ params: idParams, body: z.object({ status: z.string().trim().regex(/^[a-z_]{2,40}$/), note: trimmed(500).default(''), reason: trimmed(500).default('') }) }),
  async (req, res) => ok(res, await service.transition(req.tenant, req.user, req.valid.params.orderId, req.valid.body))
);

router.patch(
  '/:orderId',
  requirePermission('orders.edit', 'delivery.manage'),
  validate({
    params: idParams,
    body: z.object({
      internalNotes: trimmed(2000).optional(),
      branchId: objectId.optional(),
      assignedTo: z.union([objectId, z.null()]).optional(),
      estimatedReadyAt: z.coerce.date().optional()
    })
  }),
  async (req, res) => ok(res, await service.edit(req.tenant, req.user, req.valid.params.orderId, req.valid.body, ctx(req)))
);

module.exports = router;
