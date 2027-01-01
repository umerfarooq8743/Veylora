const express = require('express');
const { ok } = require('../../core/http/response');
const { validate, z, objectId, pagination, trimmed } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const audit = require('../audit/audit.service');
const service = require('./customer.service');
const { CUSTOMER_STATUS, valuesOf } = require('../../core/constants/enums');

const router = express.Router({ mergeParams: true });
router.use(requireModule('customers'));

router.get(
  '/',
  requirePermission('customers.read'),
  validate({ query: pagination.extend({ segment: z.enum(['new', 'repeat', 'inactive', 'blocked']).optional(), tag: trimmed(40).optional() }) }),
  async (req, res) => {
    const result = await service.list(req.tenant, req.valid.query);
    return ok(res, result.items, result.meta);
  }
);

router.get('/export', requirePermission('customers.read'), async (req, res) => {
  const csv = await service.exportCsv(req.tenant);
  await audit.record(audit.contextFromRequest(req), { action: 'customer.exported', resourceType: 'customer' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="customers-${new Date().toISOString().slice(0, 10)}.csv"`);
  return res.send(csv);
});

router.get('/:customerId', requirePermission('customers.read'), validate({ params: z.object({ customerId: objectId }) }), async (req, res) =>
  ok(res, await service.get(req.tenant, req.valid.params.customerId))
);

router.patch(
  '/:customerId',
  requirePermission('customers.update'),
  validate({
    params: z.object({ customerId: objectId }),
    body: z.object({
      status: z.enum(valuesOf(CUSTOMER_STATUS)).optional(),
      tags: z.array(z.string().trim().toLowerCase().min(1).max(40)).max(20).optional(),
      note: trimmed(1000).optional()
    })
  }),
  async (req, res) => ok(res, await service.update(req.tenant, req.valid.params.customerId, req.valid.body, audit.contextFromRequest(req)))
);

module.exports = router;
