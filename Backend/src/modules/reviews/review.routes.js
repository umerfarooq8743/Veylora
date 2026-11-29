const express = require('express');
const { ok } = require('../../core/http/response');
const { validate, z, objectId, pagination, trimmed } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const audit = require('../audit/audit.service');
const service = require('./review.service');

const router = express.Router({ mergeParams: true });
router.use(requireModule('reviews'));

router.get(
  '/',
  requirePermission('reviews.read'),
  validate({ query: pagination.extend({ type: z.enum(['review', 'report']).optional(), status: z.enum(['visible', 'hidden']).optional(), productId: objectId.optional() }) }),
  async (req, res) => {
    const result = await service.listForBusiness(req.tenant, req.valid.query);
    return ok(res, result.items, result.meta);
  }
);

router.patch(
  '/:reviewId',
  requirePermission('reviews.moderate'),
  validate({ params: z.object({ reviewId: objectId }), body: z.object({ status: z.enum(['visible', 'hidden']).optional(), response: trimmed(1000).optional() }) }),
  async (req, res) => ok(res, await service.moderate(req.tenant, req.valid.params.reviewId, req.valid.body, audit.contextFromRequest(req)))
);

module.exports = router;
