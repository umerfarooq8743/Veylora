const express = require('express');
const { ok } = require('../../core/http/response');
const { validate, z, objectId, pagination, boolish, trimmed } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const audit = require('../audit/audit.service');
const service = require('./inventory.service');

const router = express.Router({ mergeParams: true });
router.use(requireModule('inventory'));

router.get(
  '/',
  requirePermission('inventory.read'),
  validate({ query: pagination.extend({ branchId: objectId.optional(), lowStock: boolish.optional() }) }),
  async (req, res) => {
    const result = await service.listLevels(req.tenant, req.valid.query);
    return ok(res, result.items, result.meta);
  }
);

router.get(
  '/movements',
  requirePermission('inventory.read'),
  validate({
    query: pagination.extend({
      productId: objectId.optional(),
      branchId: objectId.optional(),
      type: z.enum(['adjustment', 'restock', 'reservation', 'release', 'sale', 'return', 'initial']).optional()
    })
  }),
  async (req, res) => {
    const result = await service.listMovements(req.tenant, req.valid.query);
    return ok(res, result.items, result.meta);
  }
);

router.post(
  '/adjust',
  requirePermission('inventory.adjust'),
  validate({
    body: z.object({
      productId: objectId,
      branchId: objectId,
      mode: z.enum(['set', 'delta']),
      quantity: z.number().int().min(-10_000_000).max(10_000_000),
      lowStockThreshold: z.number().int().min(0).max(100_000).optional(),
      reason: trimmed(300).default('')
    }).refine((value) => value.mode === 'delta' || value.quantity >= 0, { message: 'Stock level cannot be negative', path: ['quantity'] })
  }),
  async (req, res) => ok(res, await service.adjust(req.tenant, req.valid.body, audit.contextFromRequest(req)))
);

module.exports = router;
