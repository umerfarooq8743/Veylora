const { z, trimmed, requiredText, optionalObjectId, money, objectId, boolish, pagination, patchOf } = require('../../core/validation');
const { PRODUCT_STATUS, valuesOf } = require('../../core/constants/enums');

const imageUrl = z.string().trim().max(500).regex(/^(https?:\/\/|\/uploads\/)/, 'Must be an http(s) URL or an uploaded file');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

const variant = z.object({
  _id: objectId.optional(),
  name: requiredText(80),
  sku: trimmed(60).default(''),
  price: money,
  active: z.boolean().default(true)
});

const optionGroup = z.object({
  _id: objectId.optional(),
  name: requiredText(80),
  required: z.boolean().default(false),
  maxSelect: z.number().int().min(1).max(20).default(1),
  options: z
    .array(z.object({ _id: objectId.optional(), name: requiredText(80), priceDelta: money.default(0) }))
    .min(1, 'Add at least one option')
    .max(30)
});

const productShape = {
  name: requiredText(160),
  description: trimmed(4000).default(''),
  categoryId: optionalObjectId,
  images: z.array(z.object({ url: imageUrl, alt: trimmed(160).default('') })).max(10).default([]),
  price: money,
  compareAtPrice: money.nullable().optional().default(null),
  sku: trimmed(60).default(''),
  status: z.enum(valuesOf(PRODUCT_STATUS)).default('draft'),
  available: z.boolean().default(true),
  featured: z.boolean().default(false),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(40)).max(30).default([]),
  attributes: z.record(z.string().max(40), z.unknown()).default({}),
  customFields: z.record(z.string().max(40), z.unknown()).default({}),
  variants: z.array(variant).max(50).default([]),
  optionGroups: z.array(optionGroup).max(20).default([]),
  availability: z
    .object({
      days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      startTime: hhmm.nullable().optional(),
      endTime: hhmm.nullable().optional()
    })
    .default({}),
  trackInventory: z.boolean().optional()
};

const createProductSchema = z.object({
  ...productShape,
  initialStock: z.number().int().min(0).max(10_000_000).optional(),
  lowStockThreshold: z.number().int().min(0).max(100_000).optional()
});

const updateProductSchema = patchOf(productShape);

const listProductsQuery = pagination.extend({
  status: z.enum(valuesOf(PRODUCT_STATUS)).optional(),
  categoryId: objectId.optional(),
  featured: boolish.optional(),
  available: boolish.optional(),
  mine: boolish.optional(),
  includeArchived: boolish.optional()
});

const bulkSchema = z.object({
  ids: z.array(objectId).min(1).max(200),
  action: z.enum(['publish', 'unpublish', 'archive', 'feature', 'unfeature', 'make_available', 'make_unavailable', 'delete'])
});

module.exports = { createProductSchema, updateProductSchema, listProductsQuery, bulkSchema, productShape };
