const { Product, Category, Branch } = require('../../models');
const { z, money } = require('../../core/validation');
const { parseCsv, toCsv } = require('../../core/utils/csv');
const { slugify, uniqueSlug } = require('../../core/utils/slug');
const { errors } = require('../../core/http/errors');
const inventory = require('../inventory/inventory.service');
const audit = require('../audit/audit.service');
const { PRODUCT_STATUS, valuesOf } = require('../../core/constants/enums');

const MAX_ROWS = 1000;
const yes = (value) => ['true', 'yes', '1', 'y'].includes(String(value).trim().toLowerCase());

const rowSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(160),
  description: z.string().trim().max(4000).default(''),
  price: money,
  category: z.string().trim().max(80).default(''),
  sku: z.string().trim().max(60).default(''),
  status: z.enum(valuesOf(PRODUCT_STATUS)).default('draft'),
  available: z.boolean().default(true),
  featured: z.boolean().default(false),
  tags: z.array(z.string().trim().toLowerCase().max(40)).max(30).default([]),
  trackInventory: z.boolean().default(false),
  stock: z.number().int().min(0).max(10_000_000).nullable().default(null)
});

const EXPORT_COLUMNS = [
  { label: 'name', value: (p) => p.name },
  { label: 'description', value: (p) => p.description },
  { label: 'price', value: (p) => p.price },
  { label: 'category', value: (p) => p.categoryId?.name || '' },
  { label: 'sku', value: (p) => p.sku },
  { label: 'status', value: (p) => p.status },
  { label: 'available', value: (p) => (p.available ? 'true' : 'false') },
  { label: 'featured', value: (p) => (p.featured ? 'true' : 'false') },
  { label: 'tags', value: (p) => (p.tags || []).join(';') },
  { label: 'trackInventory', value: (p) => (p.trackInventory ? 'true' : 'false') }
];

function coerceRow(record) {
  return {
    name: record.name ?? '',
    description: record.description || undefined,
    price: record.price === '' || record.price === undefined ? undefined : record.price,
    category: record.category || undefined,
    sku: record.sku || undefined,
    status: record.status ? record.status.toLowerCase() : undefined,
    available: record.available === undefined || record.available === '' ? undefined : yes(record.available),
    featured: record.featured === undefined || record.featured === '' ? undefined : yes(record.featured),
    tags: record.tags ? record.tags.split(/[;|]/).map((tag) => tag.trim()).filter(Boolean) : undefined,
    trackInventory: record.trackInventory === undefined || record.trackInventory === '' ? undefined : yes(record.trackInventory),
    stock: record.stock === undefined || record.stock === '' ? undefined : Number(record.stock)
  };
}

/** Validates rows and reports per-row errors plus the actions a commit would take. */
async function validateRows(businessId, rows) {
  const [categories, existing] = await Promise.all([
    Category.find({ businessId }).select('name').lean(),
    Product.find({ businessId, deletedAt: null, sku: { $in: rows.map((row) => row.sku).filter(Boolean) } }).select('sku').lean()
  ]);
  const categoryNames = new Map(categories.map((category) => [category.name.toLowerCase(), category._id]));
  const existingSkus = new Set(existing.map((product) => product.sku));
  const seenSkus = new Set();

  return rows.map((raw, index) => {
    const parsed = rowSchema.safeParse(raw);
    if (!parsed.success) {
      return { row: index + 2, valid: false, errors: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'row'}: ${issue.message}`), data: raw };
    }
    const data = parsed.data;
    const rowErrors = [];
    if (data.sku) {
      if (seenSkus.has(data.sku)) rowErrors.push(`sku: duplicate SKU "${data.sku}" in file`);
      seenSkus.add(data.sku);
    }
    if (data.stock !== null && !data.trackInventory) rowErrors.push('stock: set trackInventory to true to import stock');
    return {
      row: index + 2,
      valid: rowErrors.length === 0,
      errors: rowErrors,
      action: data.sku && existingSkus.has(data.sku) ? 'update' : 'create',
      createsCategory: Boolean(data.category && !categoryNames.has(data.category.toLowerCase())),
      data
    };
  });
}

async function preview(tenant, csvText) {
  let parsed;
  try {
    parsed = parseCsv(csvText, { maxRows: MAX_ROWS });
  } catch (error) {
    throw errors.badRequest(error.message);
  }
  if (!parsed.headers.includes('name') || !parsed.headers.includes('price')) {
    throw errors.badRequest('The CSV must include "name" and "price" columns.');
  }
  if (parsed.records.length === 0) throw errors.badRequest('The CSV has no data rows.');
  if (parsed.records.length > MAX_ROWS) throw errors.badRequest(`Import up to ${MAX_ROWS} rows at a time.`);
  const rows = await validateRows(tenant.businessId, parsed.records.map(coerceRow));
  return {
    rows,
    summary: {
      total: rows.length,
      valid: rows.filter((row) => row.valid).length,
      invalid: rows.filter((row) => !row.valid).length,
      creates: rows.filter((row) => row.valid && row.action === 'create').length,
      updates: rows.filter((row) => row.valid && row.action === 'update').length
    }
  };
}

/** Re-validates confirmed rows server-side (never trusts the preview) and applies them. */
async function commit(tenant, user, rows, ctx) {
  if (rows.length > MAX_ROWS) throw errors.badRequest(`Import up to ${MAX_ROWS} rows at a time.`);
  const validated = await validateRows(tenant.businessId, rows);
  const defaultBranch = await Branch.findOne({ businessId: tenant.businessId, isDefault: true }).lean();
  const categoryCache = new Map((await Category.find({ businessId: tenant.businessId }).lean()).map((c) => [c.name.toLowerCase(), c._id]));
  const summary = { created: 0, updated: 0, failed: 0, errors: [] };

  for (const row of validated) {
    if (!row.valid) {
      summary.failed += 1;
      summary.errors.push({ row: row.row, errors: row.errors });
      continue;
    }
    try {
      const { category, stock, ...data } = row.data;
      let categoryId = null;
      if (category) {
        categoryId = categoryCache.get(category.toLowerCase());
        if (!categoryId) {
          const created = await Category.create({ businessId: tenant.businessId, name: category, slug: await uniqueSlug(Category, category, { businessId: tenant.businessId }) });
          categoryId = created._id;
          categoryCache.set(category.toLowerCase(), categoryId);
        }
      }
      let product = data.sku ? await Product.findOne({ businessId: tenant.businessId, sku: data.sku, deletedAt: null }) : null;
      if (product) {
        product.set({ ...data, categoryId });
        await product.save();
        summary.updated += 1;
      } else {
        product = await Product.create({
          ...data,
          categoryId,
          businessId: tenant.businessId,
          slug: await uniqueSlug(Product, slugify(data.name), { businessId: tenant.businessId }),
          createdBy: user._id
        });
        summary.created += 1;
      }
      if (stock !== null && product.trackInventory && defaultBranch) {
        await inventory.adjust(tenant, { productId: product._id, branchId: defaultBranch._id, mode: 'set', quantity: stock, reason: 'CSV import' }, ctx);
      }
    } catch (error) {
      summary.failed += 1;
      summary.errors.push({ row: row.row, errors: [error.expose ? error.message : 'Could not save this row'] });
    }
  }
  await audit.record(ctx, { action: 'product.imported', resourceType: 'product', metadata: { created: summary.created, updated: summary.updated, failed: summary.failed } });
  return summary;
}

async function exportCsv(tenant) {
  const products = await Product.find({ businessId: tenant.businessId, deletedAt: null }).populate('categoryId', 'name').sort({ name: 1 }).limit(20_000).lean();
  return toCsv(EXPORT_COLUMNS, products);
}

module.exports = { preview, commit, exportCsv, coerceRow, validateRows };
