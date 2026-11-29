const mongoose = require('mongoose');
const { Business, Membership, Role } = require('../../models');
const { SYSTEM_ROLES, ALL_PERMISSIONS } = require('../permissions/catalogue');
const { getBusinessType, CORE_MODULES } = require('../config/businessTypes');
const { errors } = require('../http/errors');

function enabledModules(business) {
  const modules = business.modules?.length ? business.modules : getBusinessType(business.type).modules;
  return [...new Set([...CORE_MODULES, ...modules])];
}

async function resolvePermissions(membership) {
  if (membership.role === 'custom') {
    const role = await Role.findOne({ _id: membership.customRoleId, businessId: membership.businessId }).lean();
    return role ? role.permissions : [];
  }
  return SYSTEM_ROLES[membership.role]?.permissions || [];
}

/**
 * Builds the tenant context for routes under /api/businesses/:businessId.
 * The business id in the URL is never trusted on its own: it is validated against the
 * authenticated user's active membership (or platform admin role) before any data access.
 * Unknown businesses and businesses the user is not a member of both return 404,
 * so business ids cannot be enumerated.
 */
async function resolveTenant(req, _res, next) {
  const { businessId } = req.params;
  if (!mongoose.isValidObjectId(businessId)) return next(errors.notFound('Business'));

  const business = await Business.findOne({ _id: businessId, deletedAt: null });
  if (!business) return next(errors.notFound('Business'));

  const isPlatformAdmin = req.user.platformRole === 'super_admin';
  let membership = null;
  let permissions;

  if (isPlatformAdmin) {
    permissions = ALL_PERMISSIONS;
  } else {
    membership = await Membership.findOne({ businessId, userId: req.user._id, status: 'active' }).lean();
    if (!membership) return next(errors.notFound('Business'));
    permissions = await resolvePermissions(membership);
  }

  if (business.status !== 'active' && !isPlatformAdmin) {
    const reading = req.method === 'GET' && req.baseUrl.endsWith(String(businessId)) && req.path === '/';
    if (!reading) {
      return next(
        errors.forbidden(
          business.status === 'suspended' ? 'This business is suspended.' : 'This business is awaiting approval.',
          business.status === 'suspended' ? 'BUSINESS_SUSPENDED' : 'BUSINESS_PENDING'
        )
      );
    }
  }

  const permissionSet = new Set(permissions);
  const branchScope = membership?.branchIds?.length ? membership.branchIds.map(String) : null;
  const modules = enabledModules(business);

  req.tenant = {
    business,
    businessId: business._id,
    membership,
    isPlatformAdmin,
    role: isPlatformAdmin ? 'platform_admin' : membership.role,
    permissions: permissionSet,
    modules,
    /** null = all branches */
    branchScope,
    can: (permission) => permissionSet.has(permission),
    canAccessBranch: (branchId) => !branchScope || (branchId && branchScope.includes(String(branchId))),
    /** Mongo filter fragment restricting a query to the member's branches. */
    branchFilter: (field = 'branchId') => (branchScope ? { [field]: { $in: branchScope.map((id) => new mongoose.Types.ObjectId(id)) } } : {})
  };
  return next();
}

function requirePermission(...anyOf) {
  return (req, _res, next) => {
    if (!req.tenant) return next(errors.forbidden());
    if (!anyOf.some((permission) => req.tenant.can(permission))) {
      return next(errors.forbidden('Your role does not allow this action.', 'PERMISSION_DENIED'));
    }
    return next();
  };
}

function requireModule(moduleKey) {
  return (req, _res, next) => {
    if (!req.tenant?.modules.includes(moduleKey)) {
      return next(errors.forbidden(`The ${moduleKey} module is not enabled for this business.`, 'MODULE_DISABLED'));
    }
    return next();
  };
}

module.exports = { resolveTenant, requirePermission, requireModule, enabledModules, resolvePermissions };
