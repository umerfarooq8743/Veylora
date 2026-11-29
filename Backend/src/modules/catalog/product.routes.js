const express = require('express');
const { ok, created, noContent } = require('../../core/http/response');
const { validate, z, objectId } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const { csvUpload, readCsvBuffer } = require('../../integrations/storage');
const audit = require('../audit/audit.service');
const service = require('./product.service');
const importer = require('./product.import');
const { createProductSchema, updateProductSchema, listProductsQuery, bulkSchema } = require('./product.schemas');

const router = express.Router({ mergeParams: true });
const idParams = z.object({ productId: objectId });
const ctx = (req) => audit.contextFromRequest(req);

router.use(requireModule('catalog'));

router.get('/', requirePermission('products.read'), validate({ query: listProductsQuery }), async (req, res) => {
  const result = await service.list(req.tenant, req.user._id, req.valid.query);
  return ok(res, result.items, result.meta);
});

router.get('/export', requirePermission('products.import'), async (req, res) => {
  const csv = await importer.exportCsv(req.tenant);
  await audit.record(ctx(req), { action: 'product.exported', resourceType: 'product' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="products-${new Date().toISOString().slice(0, 10)}.csv"`);
  return res.send(csv);
});

router.post('/import/preview', requirePermission('products.import'), csvUpload, async (req, res) =>
  ok(res, await importer.preview(req.tenant, readCsvBuffer(req.file)))
);

router.post(
  '/import/commit',
  requirePermission('products.import'),
  validate({ body: z.object({ rows: z.array(z.record(z.string(), z.unknown())).min(1).max(1000) }) }),
  async (req, res) => ok(res, await importer.commit(req.tenant, req.user, req.valid.body.rows, ctx(req)))
);

router.post('/bulk', requirePermission('products.update', 'products.update_own', 'products.delete', 'products.delete_own'), validate({ body: bulkSchema }), async (req, res) =>
  ok(res, await service.bulk(req.tenant, req.user, req.valid.body, ctx(req)))
);

router.get('/:productId', requirePermission('products.read'), validate({ params: idParams }), async (req, res) =>
  ok(res, await service.get(req.tenant, req.valid.params.productId))
);

router.post('/', requirePermission('products.create'), validate({ body: createProductSchema }), async (req, res) =>
  created(res, await service.create(req.tenant, req.user, req.valid.body, ctx(req)))
);

router.patch('/:productId', requirePermission('products.update', 'products.update_own'), validate({ params: idParams, body: updateProductSchema }), async (req, res) =>
  ok(res, await service.update(req.tenant, req.user, req.valid.params.productId, req.valid.body, ctx(req)))
);

router.post('/:productId/duplicate', requirePermission('products.create'), validate({ params: idParams }), async (req, res) =>
  created(res, await service.duplicate(req.tenant, req.user, req.valid.params.productId, ctx(req)))
);

router.delete('/:productId', requirePermission('products.delete', 'products.delete_own'), validate({ params: idParams }), async (req, res) => {
  await service.remove(req.tenant, req.user, req.valid.params.productId, ctx(req));
  return noContent(res);
});

module.exports = router;
