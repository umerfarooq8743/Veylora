const express = require('express');
const { Business, User, Membership, AuditLog } = require('../../models');
const { ok, created } = require('../../core/http/response');
const { errors } = require('../../core/http/errors');
const { validate, z, objectId, pagination, email, trimmed, escapeRegex } = require('../../core/validation');
const { paginate, parseSort } = require('../../core/utils/pagination');
const { BUSINESS_TYPE_KEYS } = require('../../core/config/businessTypes');
const { providerStatus } = require('../../integrations/payments');
const { isDeliveryConfigured } = require('../../integrations/email');
const audit = require('../audit/audit.service');
const authService = require('../auth/auth.service');
const businessService = require('../businesses/business.service');
const { createBusinessSchema } = require('../businesses/business.schemas');
const analytics = require('../analytics/analytics.service');
const { buildFilter, auditQuery } = require('../audit/audit.routes');
const { platformSearch } = require('../search/search.routes');
const { BUSINESS_STATUS, PLATFORM_ROLE, USER_STATUS, valuesOf } = require('../../core/constants/enums');

/** /api/platform — every route requires a platform super admin (enforced in app.js). */
const router = express.Router();
const ctx = (req) => audit.contextFromRequest(req);

router.get('/dashboard', validate({ query: z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }) }), async (req, res) =>
  ok(res, await analytics.platformDashboard(req.valid.query))
);

router.get('/integrations', (_req, res) => ok(res, { payments: providerStatus(), email: { deliveryConfigured: isDeliveryConfigured() } }));

router.use('/search', platformSearch);

router.get(
  '/businesses',
  validate({ query: pagination.extend({ status: z.enum(valuesOf(BUSINESS_STATUS)).optional(), type: z.enum(BUSINESS_TYPE_KEYS).optional() }) }),
  async (req, res) => {
    const { page, limit, q, sort, status, type } = req.valid.query;
    const filter = { deletedAt: null };
    if (status) filter.status = status;
    if (type) filter.type = type;
    if (q) filter.$or = [{ name: { $regex: escapeRegex(q), $options: 'i' } }, { slug: { $regex: escapeRegex(q), $options: 'i' } }];
    const result = await paginate(Business, filter, {
      page,
      limit,
      sort: parseSort(sort, ['createdAt', 'name', 'status']),
      select: '-settings',
      populate: [{ path: 'ownerId', select: 'name email' }]
    });
    return ok(res, result.items, result.meta);
  }
);

/** Create a business on behalf of an existing user (the owner). */
router.post('/businesses', validate({ body: createBusinessSchema.extend({ ownerEmail: email }) }), async (req, res) => {
  const { ownerEmail, ...input } = req.valid.body;
  const owner = await User.findOne({ email: ownerEmail });
  if (!owner) throw errors.badRequest('The owner must have a Veylora account first.');
  const business = await businessService.createBusiness({ owner, input, ctx: ctx(req), byPlatformAdmin: true });
  return created(res, businessService.serializeBusiness(business));
});

router.patch(
  '/businesses/:businessId/status',
  validate({ params: z.object({ businessId: objectId }), body: z.object({ status: z.enum(['active', 'suspended']), reason: trimmed(300).default('') }) }),
  async (req, res) => {
    const business = await businessService.setStatus(req.valid.params.businessId, req.valid.body.status, req.valid.body.reason, ctx(req));
    return ok(res, businessService.serializeBusiness(business));
  }
);

router.get(
  '/users',
  validate({ query: pagination.extend({ status: z.enum(valuesOf(USER_STATUS)).optional(), platformRole: z.enum(valuesOf(PLATFORM_ROLE)).optional() }) }),
  async (req, res) => {
    const { page, limit, q, sort, status, platformRole } = req.valid.query;
    const filter = {};
    if (status) filter.status = status;
    if (platformRole) filter.platformRole = platformRole;
    if (q) filter.$or = [{ name: { $regex: escapeRegex(q), $options: 'i' } }, { email: { $regex: escapeRegex(q), $options: 'i' } }];
    const result = await paginate(User, filter, { page, limit, sort: parseSort(sort, ['createdAt', 'name', 'lastLoginAt']), select: 'name email platformRole status lastLoginAt createdAt emailVerifiedAt' });
    const counts = await Membership.aggregate([{ $match: { userId: { $in: result.items.map((user) => user._id) }, status: 'active' } }, { $group: { _id: '$userId', count: { $sum: 1 } } }]);
    const countMap = new Map(counts.map((row) => [String(row._id), row.count]));
    return ok(res, result.items.map((user) => ({ ...user, businessCount: countMap.get(String(user._id)) || 0 })), result.meta);
  }
);

router.patch(
  '/users/:userId',
  validate({ params: z.object({ userId: objectId }), body: z.object({ status: z.enum(valuesOf(USER_STATUS)).optional(), platformRole: z.enum(valuesOf(PLATFORM_ROLE)).optional() }) }),
  async (req, res) => {
    if (String(req.valid.params.userId) === String(req.user._id)) throw errors.forbidden('You cannot change your own platform access.');
    const user = await User.findById(req.valid.params.userId);
    if (!user) throw errors.notFound('User');
    const before = { status: user.status, platformRole: user.platformRole };
    if (req.valid.body.platformRole === 'user' && user.platformRole === 'super_admin') {
      const admins = await User.countDocuments({ platformRole: 'super_admin', status: 'active' });
      if (admins <= 1) throw errors.conflict('At least one active platform administrator is required.');
    }
    user.set(req.valid.body);
    await user.save();
    if (user.status === 'disabled') await authService.revokeAllSessions(user._id, { reason: 'account_disabled' });
    await audit.record(ctx(req), { action: 'platform.user_updated', resourceType: 'user', resourceId: user._id, before, after: { status: user.status, platformRole: user.platformRole } });
    return ok(res, { _id: user._id, status: user.status, platformRole: user.platformRole });
  }
);

router.get('/audit-logs', validate({ query: auditQuery.extend({ businessId: objectId.optional() }) }), async (req, res) => {
  const { businessId, ...rest } = req.valid.query;
  const result = await paginate(AuditLog, buildFilter(businessId ? { businessId } : {}, rest), { page: rest.page, limit: rest.limit, sort: { createdAt: -1 } });
  return ok(res, result.items, result.meta);
});

module.exports = router;
