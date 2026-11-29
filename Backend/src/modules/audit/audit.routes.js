const express = require('express');
const { AuditLog } = require('../../models');
const { ok } = require('../../core/http/response');
const { validate, z, objectId, pagination, escapeRegex } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const { paginate } = require('../../core/utils/pagination');

const query = pagination.extend({
  action: z.string().trim().max(80).optional(),
  resourceType: z.string().trim().max(40).optional(),
  resourceId: z.string().trim().max(64).optional(),
  actorId: objectId.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional()
});

function buildFilter(base, { action, resourceType, resourceId, actorId, from, to, q }) {
  const filter = { ...base };
  if (action) filter.action = { $regex: `^${escapeRegex(action)}` };
  if (resourceType) filter.resourceType = resourceType;
  if (resourceId) filter.resourceId = resourceId;
  if (actorId) filter.actorId = actorId;
  if (q) filter.$or = [{ actorName: { $regex: escapeRegex(q), $options: 'i' } }, { actorEmail: { $regex: escapeRegex(q), $options: 'i' } }];
  if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  return filter;
}

/** Business audit log (read-only; there are no write/delete endpoints by design). */
const businessAudit = express.Router({ mergeParams: true });
businessAudit.use(requireModule('audit'));
businessAudit.get('/', requirePermission('audit.read'), validate({ query }), async (req, res) => {
  const result = await paginate(AuditLog, buildFilter({ businessId: req.tenant.businessId }, req.valid.query), { page: req.valid.query.page, limit: req.valid.query.limit, sort: { createdAt: -1 } });
  return ok(res, result.items, result.meta);
});

module.exports = { businessAudit, buildFilter, auditQuery: query };
