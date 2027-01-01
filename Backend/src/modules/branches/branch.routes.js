const { Branch, Order } = require('../../models');
const { tenantCrud } = require('../../core/http/tenantCrud');
const { errors } = require('../../core/http/errors');
const { z, trimmed, requiredText, boolish, patchOf } = require('../../core/validation');
const { BRANCH_STATUS, valuesOf } = require('../../core/constants/enums');

const zone = z.object({
  _id: z.string().optional(),
  name: requiredText(80),
  areas: z.array(trimmed(100)).max(100).default([]),
  fee: z.number().min(0).max(1_000_000),
  minimumOrder: z.number().min(0).max(100_000_000).default(0),
  estimatedMinutes: z.number().int().min(0).max(24 * 60).default(45),
  active: z.boolean().default(true)
});

const base = {
  name: requiredText(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,12}$/, 'Use up to 12 letters, digits or dashes'),
  phone: trimmed(20).default(''),
  address: z.object({ line1: trimmed(200).default(''), city: trimmed(100).default(''), postalCode: trimmed(20).default('') }).prefault({}),
  isDefault: z.boolean().default(false),
  status: z.enum(valuesOf(BRANCH_STATUS)).default('active'),
  deliveryZones: z.array(zone).max(50).default([])
};

const createSchema = z.object(base);
const updateSchema = patchOf(base);

async function ensureSingleDefault(doc) {
  if (doc.isDefault) {
    await Branch.updateMany({ businessId: doc.businessId, _id: { $ne: doc._id } }, { isDefault: false });
  }
}

module.exports = tenantCrud({
  model: Branch,
  resource: 'branch',
  label: 'Branch',
  readPermission: ['business.read', 'branches.manage'],
  writePermission: 'branches.manage',
  createSchema,
  updateSchema,
  filterSchema: z.object({ status: z.enum(valuesOf(BRANCH_STATUS)).optional(), active: boolish.optional() }),
  buildFilter: (filters, req) => ({
    ...(filters.status ? { status: filters.status } : {}),
    ...(req.tenant.branchScope ? { _id: { $in: req.tenant.branchScope } } : {})
  }),
  searchFields: ['name', 'code', 'address.city'],
  sortFields: ['name', 'createdAt', 'code'],
  defaultSort: { isDefault: -1, name: 1 },
  auditFields: ['name', 'code', 'status', 'isDefault', 'deliveryZones', 'address', 'phone'],
  hooks: {
    afterCreate: ensureSingleDefault,
    beforeUpdate: async (data, doc, req) => {
      if (!req.tenant.canAccessBranch(doc._id)) throw errors.notFound('Branch');
      if (doc.isDefault && data.isDefault === false) {
        throw errors.badRequest('Mark another branch as default instead of unsetting the default branch.');
      }
      if (doc.isDefault && data.status === 'inactive') throw errors.badRequest('The default branch cannot be deactivated.');
      return data;
    },
    afterUpdate: ensureSingleDefault,
    beforeDelete: async (doc) => {
      if (doc.isDefault) throw errors.badRequest('The default branch cannot be deleted.');
      if (await Order.exists({ businessId: doc.businessId, branchId: doc._id })) {
        throw errors.conflict('This branch has orders. Deactivate it instead of deleting it.', 'BRANCH_IN_USE');
      }
    }
  }
});
