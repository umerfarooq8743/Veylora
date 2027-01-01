const { Product, Category, Branch, InventoryLevel } = require('../../models');
const { errors } = require('../../core/http/errors');
const { uniqueSlug } = require('../../core/utils/slug');
const { searchFilter, parseSort, paginate } = require('../../core/utils/pagination');
const { getBusinessType } = require('../../core/config/businessTypes');
const { resolveSettings } = require('../../core/settings/registry');
const inventory = require('../inventory/inventory.service');
const audit = require('../audit/audit.service');

const AUDIT_FIELDS = ['name', 'price', 'compareAtPrice', 'status', 'available', 'featured', 'categoryId', 'sku', 'trackInventory', 'variants', 'optionGroups'];
const SORT_FIELDS = ['createdAt', 'name', 'price', 'soldCount', 'updatedAt'];

/** Validates vertical attributes against the business type definition. */
function normaliseAttributes(business, attributes = {}) {
  const definitions = getBusinessType(business.type).attributes;
  const result = {};
  const issues = [];
  for (const [key, raw] of Object.entries(attributes)) {
    const definition = definitions.find((item) => item.key === key);
    if (!definition) {
      issues.push({ path: `attributes.${key}`, message: 'Unknown attribute for this business type' });
      continue;
    }
    if (raw === null || raw === '' || raw === undefined) continue;
    if (definition.type === 'list') {
      const list = Array.isArray(raw) ? raw : String(raw).split(',');
      result[key] = list.map((item) => String(item).trim().slice(0, 60)).filter(Boolean).slice(0, 40);
    } else if (definition.type === 'number') {
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0 || value > 1_000_000) issues.push({ path: `attributes.${key}`, message: 'Must be a positive number' });
      else result[key] = value;
    } else {
      result[key] = String(raw).trim().slice(0, 200);
    }
  }
  if (issues.length) throw errors.validation(issues);
  return result;
}

/** Validates values against the business's custom field definitions (Settings → Advanced). */
function normaliseCustomFields(business, values = {}, { partial = false } = {}) {
  const definitions = resolveSettings(business).advanced.customFields;
  const result = {};
  const issues = [];
  for (const definition of definitions) {
    const raw = values[definition.key];
    if (raw === undefined || raw === null || raw === '') {
      if (definition.required && !partial) issues.push({ path: `customFields.${definition.key}`, message: `${definition.label} is required` });
      continue;
    }
    if (definition.type === 'number') {
      const value = Number(raw);
      if (!Number.isFinite(value)) issues.push({ path: `customFields.${definition.key}`, message: 'Must be a number' });
      else result[definition.key] = value;
    } else if (definition.type === 'boolean') {
      result[definition.key] = raw === true || raw === 'true';
    } else if (definition.type === 'select') {
      if (!definition.options.includes(String(raw))) issues.push({ path: `customFields.${definition.key}`, message: 'Choose one of the listed options' });
      else result[definition.key] = String(raw);
    } else {
      result[definition.key] = String(raw).trim().slice(0, 500);
    }
  }
  const unknown = Object.keys(values).filter((key) => !definitions.some((definition) => definition.key === key));
  unknown.forEach((key) => issues.push({ path: `customFields.${key}`, message: 'Unknown custom field' }));
  if (issues.length) throw errors.validation(issues);
  return result;
}

async function assertCategory(categoryId, businessId) {
  if (categoryId && !(await Category.exists({ _id: categoryId, businessId }))) {
    throw errors.badRequest('Category not found in this business.');
  }
}

/** Resource-level authorization: full permission, or the *_own variant plus authorship. */
function assertCanModify(tenant, product, userId, action) {
  if (tenant.can(`products.${action}`)) return;
  if (tenant.can(`products.${action}_own`) && product.createdBy && String(product.createdBy) === String(userId)) return;
  throw errors.forbidden('You can only modify products you created.', 'NOT_OWNER');
}

function ownershipFilter(tenant, userId, action) {
  if (tenant.can(`products.${action}`)) return {};
  if (tenant.can(`products.${action}_own`)) return { createdBy: userId };
  return { _id: null };
}

async function list(tenant, userId, query) {
  const { page, limit, q, sort, status, categoryId, featured, available, mine, includeArchived } = query;
  /** @type {import('../../types').MongoFilter} */
  const filter = { businessId: tenant.businessId, deletedAt: null, ...searchFilter(q, ['name', 'sku', 'tags']) };
  if (status) filter.status = status;
  else if (!includeArchived) filter.status = { $ne: 'archived' };
  if (categoryId) filter.categoryId = categoryId;
  if (featured !== undefined) filter.featured = featured;
  if (available !== undefined) filter.available = available;
  if (mine) filter.createdBy = userId;

  const result = await paginate(Product, filter, {
    page,
    limit,
    sort: parseSort(sort, SORT_FIELDS),
    populate: [{ path: 'categoryId', select: 'name' }, { path: 'createdBy', select: 'name' }]
  });
  const stock = await inventory.stockSummary(tenant.businessId, result.items.filter((p) => p.trackInventory).map((p) => p._id), tenant.branchScope);
  result.items = result.items.map((product) => ({ ...product, stock: stock.get(String(product._id)) || null }));
  return result;
}

async function get(tenant, productId) {
  const product = await Product.findOne({ _id: productId, businessId: tenant.businessId, deletedAt: null })
    .populate('categoryId', 'name')
    .populate('createdBy', 'name')
    .lean();
  if (!product) throw errors.notFound('Product');
  const levels = await InventoryLevel.find({ businessId: tenant.businessId, productId, ...tenant.branchFilter() })
    .populate('branchId', 'name code')
    .lean();
  return { ...product, inventory: levels };
}

async function create(tenant, user, input, ctx) {
  const business = tenant.business;
  await assertCategory(input.categoryId, business._id);
  const { initialStock, lowStockThreshold, ...data } = input;
  const product = await Product.create({
    ...data,
    businessId: business._id,
    slug: await uniqueSlug(Product, data.name, { businessId: business._id }),
    attributes: normaliseAttributes(business, data.attributes),
    customFields: normaliseCustomFields(business, data.customFields),
    trackInventory: data.trackInventory ?? getBusinessType(business.type).trackInventoryByDefault,
    createdBy: user._id
  });

  if (product.trackInventory && (initialStock !== undefined || lowStockThreshold !== undefined)) {
    const branch = await Branch.findOne({ businessId: business._id, isDefault: true }).lean();
    if (branch) {
      await inventory.adjust(tenant, {
        productId: product._id,
        branchId: branch._id,
        mode: 'set',
        quantity: initialStock ?? 0,
        lowStockThreshold,
        reason: 'Initial stock',
        type: 'initial'
      }, ctx);
    }
  }

  await audit.record(ctx, { action: 'product.created', resourceType: 'product', resourceId: product._id, after: pickAudit(product) });
  return product;
}

async function update(tenant, user, productId, input, ctx) {
  const product = await Product.findOne({ _id: productId, businessId: tenant.businessId, deletedAt: null });
  if (!product) throw errors.notFound('Product');
  assertCanModify(tenant, product, user._id, 'update');
  await assertCategory(input.categoryId, tenant.businessId);

  const before = product.toObject();
  const data = { ...input };
  if (data.attributes) data.attributes = normaliseAttributes(tenant.business, data.attributes);
  if (data.customFields) data.customFields = normaliseCustomFields(tenant.business, data.customFields, { partial: true });
  if (data.name && data.name !== product.name) {
    data.slug = await uniqueSlug(Product, data.name, { businessId: tenant.businessId }, product._id);
  }
  product.set(data);
  await product.save();

  const change = audit.diff(before, product.toObject(), AUDIT_FIELDS);
  if (change.changed.length) {
    await audit.record(ctx, { action: 'product.updated', resourceType: 'product', resourceId: product._id, before: change.before, after: change.after });
  }
  if (change.changed.includes('price')) {
    await audit.record(ctx, {
      action: 'product.price_changed',
      resourceType: 'product',
      resourceId: product._id,
      before: { price: before.price },
      after: { price: product.price }
    });
  }
  return product;
}

async function remove(tenant, user, productId, ctx) {
  const product = await Product.findOne({ _id: productId, businessId: tenant.businessId, deletedAt: null });
  if (!product) throw errors.notFound('Product');
  assertCanModify(tenant, product, user._id, 'delete');
  // Soft delete: order history keeps referencing the product snapshot.
  product.deletedAt = new Date();
  product.status = 'archived';
  await product.save();
  await audit.record(ctx, { action: 'product.deleted', resourceType: 'product', resourceId: product._id, before: pickAudit(product) });
}

async function duplicate(tenant, user, productId, ctx) {
  const source = await Product.findOne({ _id: productId, businessId: tenant.businessId, deletedAt: null }).lean();
  if (!source) throw errors.notFound('Product');
  const { _id, createdAt, updatedAt, rating, soldCount, slug, legacyDishId, __v, ...rest } = source;
  const copy = await Product.create({
    ...rest,
    name: `${source.name} (copy)`.slice(0, 160),
    slug: await uniqueSlug(Product, `${source.name} copy`, { businessId: tenant.businessId }),
    status: 'draft',
    featured: false,
    createdBy: user._id,
    variants: source.variants.map(({ _id: _v, ...variant }) => variant),
    optionGroups: source.optionGroups.map(({ _id: _g, ...group }) => ({ ...group, options: group.options.map(({ _id: _o, ...option }) => option) }))
  });
  await audit.record(ctx, { action: 'product.duplicated', resourceType: 'product', resourceId: copy._id, metadata: { sourceId: source._id } });
  return copy;
}

const BULK_UPDATES = {
  publish: { status: 'published' },
  unpublish: { status: 'draft' },
  archive: { status: 'archived' },
  feature: { featured: true },
  unfeature: { featured: false },
  make_available: { available: true },
  make_unavailable: { available: false }
};

async function bulk(tenant, user, { ids, action }, ctx) {
  const permissionAction = action === 'delete' || action === 'archive' ? 'delete' : 'update';
  const filter = { _id: { $in: ids }, businessId: tenant.businessId, deletedAt: null, ...ownershipFilter(tenant, user._id, permissionAction) };
  const update = action === 'delete' ? { deletedAt: new Date(), status: 'archived' } : BULK_UPDATES[action];
  const result = await Product.updateMany(filter, { $set: update });
  await audit.record(ctx, { action: `product.bulk_${action}`, resourceType: 'product', metadata: { ids, matched: result.matchedCount, modified: result.modifiedCount } });
  return { requested: ids.length, updated: result.modifiedCount, skipped: ids.length - result.matchedCount };
}

function pickAudit(product) {
  const plain = product.toObject ? product.toObject() : product;
  return Object.fromEntries(AUDIT_FIELDS.map((field) => [field, plain[field]]));
}

module.exports = { list, get, create, update, remove, duplicate, bulk, normaliseAttributes, normaliseCustomFields, assertCanModify, ownershipFilter };
