const express = require('express');
const { config } = require('../../config/env');
const { ok, created } = require('../../core/http/response');
const { errors } = require('../../core/http/errors');
const { validate, z } = require('../../core/validation');
const { resolveTenant, requirePermission } = require('../../core/middleware/tenant');
const { SECTION_KEYS, resolveSettings } = require('../../core/settings/registry');
const { User } = require('../../models');
const audit = require('../audit/audit.service');
const authService = require('../auth/auth.service');
const { serializeMemberships } = require('../auth/auth.routes');
const service = require('./business.service');
const { createBusinessSchema, updateBusinessSchema } = require('./business.schemas');

/**
 * /api/businesses
 *   GET  /            businesses the current user belongs to
 *   POST /            self-serve business onboarding (creator becomes owner)
 *   /:businessId/...  tenant-scoped API (see mountTenantRoutes)
 */
function buildBusinessRouter(tenantRouters) {
  const router = express.Router();

  router.get('/', async (req, res) => ok(res, serializeMemberships(await authService.listMemberships(req.user._id))));

  router.get('/metadata', (_req, res) => ok(res, service.catalogueMetadata()));

  router.post('/', validate({ body: createBusinessSchema }), async (req, res) => {
    const isPlatformAdmin = req.user.platformRole === 'super_admin';
    if (!config.allowSelfServeBusinesses && !isPlatformAdmin) {
      throw errors.forbidden('Business creation is limited to platform administrators.');
    }
    const business = await service.createBusiness({
      owner: req.user,
      input: req.valid.body,
      ctx: audit.contextFromRequest(req),
      byPlatformAdmin: isPlatformAdmin
    });
    return created(res, service.serializeBusiness(business));
  });

  const tenant = express.Router({ mergeParams: true });
  tenant.use(resolveTenant);

  tenant.get('/', async (req, res) => {
    await User.updateOne({ _id: req.user._id }, { lastBusinessId: req.tenant.businessId });
    return ok(res, await service.getContext(req.tenant));
  });

  tenant.patch('/', requirePermission('business.update'), validate({ body: updateBusinessSchema }), async (req, res) => {
    const business = await service.updateBusiness(req.tenant, req.valid.body, audit.contextFromRequest(req));
    return ok(res, service.serializeBusiness(business));
  });

  tenant.get('/settings', requirePermission('settings.read', 'settings.update'), (req, res) =>
    ok(res, resolveSettings(req.tenant.business))
  );

  tenant.patch(
    '/settings/:section',
    requirePermission('settings.update'),
    validate({ params: z.object({ section: z.enum(SECTION_KEYS) }), body: z.record(z.string(), z.unknown()) }),
    async (req, res) => {
      const settings = await service.updateSettingsSection(req.tenant, req.valid.params.section, req.valid.body, audit.contextFromRequest(req));
      return ok(res, settings);
    }
  );

  for (const [path, subRouter] of Object.entries(tenantRouters)) {
    tenant.use(path, subRouter);
  }

  router.use('/:businessId', tenant);
  return router;
}

module.exports = { buildBusinessRouter };
