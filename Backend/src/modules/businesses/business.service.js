const { Business, Branch, Membership, Category, User } = require('../../models');
const { config } = require('../../config/env');
const { errors } = require('../../core/http/errors');
const { uniqueSlug, slugify } = require('../../core/utils/slug');
const { getBusinessType, BUSINESS_TYPES } = require('../../core/config/businessTypes');
const { resolveSettings, sections } = require('../../core/settings/registry');
const { PERMISSION_GROUPS } = require('../../core/permissions/catalogue');
const { parseOrThrow } = require('../../core/validation');
const audit = require('../audit/audit.service');

const EDITABLE_FIELDS = ['name', 'description', 'logoUrl', 'coverUrl', 'contact', 'address', 'currency', 'timezone', 'locale', 'tax', 'type', 'modules'];

async function createBusiness({ owner, input, ctx, byPlatformAdmin = false }) {
  const typeConfig = getBusinessType(input.type);
  const status = byPlatformAdmin || config.autoApproveBusinesses ? 'active' : 'pending';

  const business = await Business.create({
    ...input,
    slug: await uniqueSlug(Business, input.slug || input.name),
    ownerId: owner._id,
    status,
    modules: input.modules?.length ? input.modules : typeConfig.modules,
    settings: {}
  });

  try {
    const branch = await Branch.create({
      businessId: business._id,
      name: input.branchName || 'Main branch',
      code: 'MAIN',
      isDefault: true,
      phone: input.contact?.phone || '',
      address: { line1: input.address?.line1 || '', city: input.address?.city || '' }
    });
    await Membership.create({
      businessId: business._id,
      userId: owner._id,
      role: 'owner',
      status: 'active',
      joinedAt: new Date()
    });
    if (typeConfig.defaultCategories.length) {
      await Category.insertMany(
        typeConfig.defaultCategories.map((name, index) => ({
          businessId: business._id,
          name,
          slug: slugify(name),
          sortOrder: index
        }))
      );
    }
    await User.updateOne({ _id: owner._id }, { lastBusinessId: business._id });
    await audit.record(ctx, {
      action: 'business.created',
      resourceType: 'business',
      resourceId: business._id,
      businessId: business._id,
      after: { name: business.name, type: business.type, status, ownerId: owner._id, defaultBranchId: branch._id }
    });
  } catch (error) {
    // Compensate so a half-created tenant never remains.
    await Promise.all([
      Branch.deleteMany({ businessId: business._id }),
      Membership.deleteMany({ businessId: business._id }),
      Category.deleteMany({ businessId: business._id }),
      Business.deleteOne({ _id: business._id })
    ]);
    throw error;
  }
  return business;
}

async function updateBusiness(tenant, input, ctx) {
  const business = tenant.business;
  const before = business.toObject();
  for (const field of EDITABLE_FIELDS) {
    if (input[field] !== undefined) business[field] = input[field];
  }
  if (input.modules && !tenant.isPlatformAdmin && tenant.role !== 'owner') {
    throw errors.forbidden('Only the business owner can change enabled modules.');
  }
  await business.save();
  const change = audit.diff(before, business.toObject(), EDITABLE_FIELDS);
  if (change.changed.length) {
    await audit.record(ctx, { action: 'business.updated', resourceType: 'business', resourceId: business._id, before: change.before, after: change.after });
  }
  return business;
}

async function updateSettingsSection(tenant, sectionKey, values, ctx) {
  const section = sections[sectionKey];
  if (!section) throw errors.notFound('Settings section');
  const parsed = parseOrThrow(section.schema, values);
  const business = tenant.business;
  const before = resolveSettings(business)[sectionKey];

  if (sectionKey === 'orders') {
    const workflow = getBusinessType(business.type).workflow;
    const known = new Set(workflow.statuses.map((status) => status.key));
    const unknown = parsed.customerCancellableStatuses.filter((status) => !known.has(status) || status === 'completed' || status === 'cancelled');
    if (unknown.length) {
      throw errors.validation([{ path: 'customerCancellableStatuses', message: `Invalid statuses: ${unknown.join(', ')}` }]);
    }
  }

  business.settings = { ...(business.settings || {}), [sectionKey]: parsed };
  business.markModified('settings');
  await business.save();
  await audit.record(ctx, { action: 'settings.updated', resourceType: 'settings', resourceId: sectionKey, before, after: parsed });
  return resolveSettings(business);
}

async function setStatus(businessId, status, reason, ctx) {
  const business = await Business.findOne({ _id: businessId, deletedAt: null });
  if (!business) throw errors.notFound('Business');
  const before = business.status;
  business.status = status;
  business.statusReason = reason || '';
  await business.save();
  await audit.record(ctx, {
    action: `business.${status === 'active' ? 'activated' : status}`,
    resourceType: 'business',
    resourceId: business._id,
    businessId: business._id,
    before: { status: before },
    after: { status, reason }
  });
  return business;
}

/** Everything the dashboard needs to render a business workspace for the current member. */
async function getContext(tenant) {
  const business = tenant.business;
  const typeConfig = getBusinessType(business.type);
  const settings = resolveSettings(business);
  const branchFilter = { businessId: business._id, ...(tenant.branchScope ? { _id: { $in: tenant.branchScope } } : {}) };
  const branches = await Branch.find(branchFilter).sort({ isDefault: -1, name: 1 }).lean();

  return {
    business: serializeBusiness(business),
    role: tenant.role,
    permissions: [...tenant.permissions],
    modules: tenant.modules,
    branchScope: tenant.branchScope,
    branches,
    settings,
    typeConfig: {
      key: business.type,
      label: typeConfig.label,
      group: typeConfig.group,
      labels: settings.advanced.labels,
      attributes: typeConfig.attributes,
      workflow: typeConfig.workflow,
      trackInventoryByDefault: typeConfig.trackInventoryByDefault
    }
  };
}

function serializeBusiness(business) {
  const plain = typeof business.toObject === 'function' ? business.toObject() : business;
  const { settings, legacyChefId, __v, ...rest } = plain;
  return rest;
}

function catalogueMetadata() {
  return {
    businessTypes: Object.entries(BUSINESS_TYPES).map(([key, value]) => ({ key, label: value.label, group: value.group, modules: value.modules })),
    permissions: PERMISSION_GROUPS
  };
}

module.exports = { createBusiness, updateBusiness, updateSettingsSection, setStatus, getContext, serializeBusiness, catalogueMetadata, EDITABLE_FIELDS };
