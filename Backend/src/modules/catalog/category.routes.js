const { Category, Product } = require('../../models');
const { tenantCrud } = require('../../core/http/tenantCrud');
const { errors } = require('../../core/http/errors');
const { uniqueSlug } = require('../../core/utils/slug');
const { z, trimmed, requiredText, optionalObjectId, boolish, patchOf } = require('../../core/validation');

const base = {
  name: requiredText(80),
  parentId: optionalObjectId,
  description: trimmed(500).default(''),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true)
};

async function assertParent(parentId, businessId, selfId) {
  if (!parentId) return;
  if (selfId && String(parentId) === String(selfId)) throw errors.badRequest('A category cannot be its own parent.');
  const parent = await Category.findOne({ _id: parentId, businessId }).lean();
  if (!parent) throw errors.badRequest('Parent category not found in this business.');
  if (parent.parentId) throw errors.badRequest('Only two category levels (category and subcategory) are supported.');
}

module.exports = tenantCrud({
  model: Category,
  resource: 'category',
  label: 'Category',
  module: 'catalog',
  readPermission: ['products.read', 'categories.manage'],
  writePermission: 'categories.manage',
  createSchema: z.object(base),
  updateSchema: patchOf(base),
  filterSchema: z.object({ active: boolish.optional(), parentId: optionalObjectId }),
  buildFilter: (filters) => ({
    ...(filters.active !== undefined ? { active: filters.active } : {}),
    ...(filters.parentId ? { parentId: filters.parentId } : {})
  }),
  sortFields: ['name', 'sortOrder', 'createdAt'],
  defaultSort: { sortOrder: 1, name: 1 },
  auditFields: ['name', 'parentId', 'active', 'sortOrder'],
  hooks: {
    beforeCreate: async (data, req) => {
      await assertParent(data.parentId, req.tenant.businessId);
      return { ...data, slug: await uniqueSlug(Category, data.name, { businessId: req.tenant.businessId }) };
    },
    beforeUpdate: async (data, doc, req) => {
      await assertParent(data.parentId, req.tenant.businessId, doc._id);
      if (data.name && data.name !== doc.name) {
        return { ...data, slug: await uniqueSlug(Category, data.name, { businessId: req.tenant.businessId }, doc._id) };
      }
      return data;
    },
    beforeDelete: async (doc) => {
      if (await Category.exists({ businessId: doc.businessId, parentId: doc._id })) {
        throw errors.conflict('Delete or move the subcategories first.', 'CATEGORY_HAS_CHILDREN');
      }
      await Product.updateMany({ businessId: doc.businessId, categoryId: doc._id }, { categoryId: null });
    }
  }
});
