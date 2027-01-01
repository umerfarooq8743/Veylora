const express = require('express');
const { ok, created, noContent } = require('./response');
const { errors } = require('./errors');
const { validate, objectId, pagination, z } = require('../validation');
const { requirePermission, requireModule } = require('../middleware/tenant');
const { parseSort, searchFilter, paginate } = require('../utils/pagination');
const audit = require('../../modules/audit/audit.service');

/**
 * Builds a standard CRUD router for a tenant-owned resource. Every query is scoped with
 * `businessId: req.tenant.businessId`, so tenant isolation for these resources lives in
 * exactly one place. Hooks allow resource-specific rules without duplicating the plumbing.
 * @param {import('../../types').CrudOptions} options
 */
function tenantCrud({
  model,
  resource,
  label,
  module,
  readPermission,
  writePermission,
  createSchema,
  updateSchema,
  filterSchema = z.object({}),
  buildFilter = () => ({}),
  searchFields = ['name'],
  sortFields = ['createdAt', 'name'],
  defaultSort = { createdAt: -1 },
  auditFields = [],
  hooks = {}
}) {
  const router = express.Router({ mergeParams: true });
  if (module) router.use(requireModule(module));
  const idParams = z.object({ id: objectId });
  const scoped = (req, extra = {}) => ({ businessId: req.tenant.businessId, ...extra });

  async function load(req) {
    const doc = await model.findOne(scoped(req, { _id: req.valid.params.id }));
    if (!doc) throw errors.notFound(label);
    return doc;
  }

  router.get('/', requirePermission(...[readPermission, writePermission].flat()), validate({ query: pagination.extend(filterSchema.shape) }), async (req, res) => {
    const { page, limit, q, sort, ...filters } = req.valid.query;
    const filter = { ...scoped(req), ...searchFilter(q, searchFields), ...(await buildFilter(filters, req)) };
    const result = await paginate(model, filter, { page, limit, sort: parseSort(sort, sortFields, defaultSort) });
    return ok(res, result.items, result.meta);
  });

  router.get('/:id', requirePermission(...[readPermission, writePermission].flat()), validate({ params: idParams }), async (req, res) => {
    const doc = await load(req);
    return ok(res, doc);
  });

  router.post('/', requirePermission(writePermission), validate({ body: createSchema }), async (req, res) => {
    const data = hooks.beforeCreate ? await hooks.beforeCreate(req.valid.body, req) : req.valid.body;
    const doc = await model.create({ ...data, businessId: req.tenant.businessId });
    if (hooks.afterCreate) await hooks.afterCreate(doc, req);
    await audit.record(audit.contextFromRequest(req), {
      action: `${resource}.created`,
      resourceType: resource,
      resourceId: doc._id,
      after: pick(doc, auditFields)
    });
    return created(res, doc);
  });

  router.patch('/:id', requirePermission(writePermission), validate({ params: idParams, body: updateSchema }), async (req, res) => {
    const doc = await load(req);
    const before = doc.toObject();
    const data = hooks.beforeUpdate ? await hooks.beforeUpdate(req.valid.body, doc, req) : req.valid.body;
    doc.set(data);
    await doc.save();
    if (hooks.afterUpdate) await hooks.afterUpdate(doc, req);
    const change = audit.diff(before, doc.toObject(), auditFields);
    if (change.changed.length) {
      await audit.record(audit.contextFromRequest(req), {
        action: `${resource}.updated`,
        resourceType: resource,
        resourceId: doc._id,
        before: change.before,
        after: change.after
      });
    }
    return ok(res, doc);
  });

  router.delete('/:id', requirePermission(writePermission), validate({ params: idParams }), async (req, res) => {
    const doc = await load(req);
    if (hooks.beforeDelete) await hooks.beforeDelete(doc, req);
    await model.deleteOne(scoped(req, { _id: doc._id }));
    await audit.record(audit.contextFromRequest(req), {
      action: `${resource}.deleted`,
      resourceType: resource,
      resourceId: doc._id,
      before: pick(doc, auditFields)
    });
    return noContent(res);
  });

  return router;
}

function pick(doc, fields) {
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return Object.fromEntries(fields.map((field) => [field, plain[field]]));
}

module.exports = { tenantCrud };
