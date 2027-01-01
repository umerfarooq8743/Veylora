const { Coupon, Promotion, Product } = require('../../models');
const { tenantCrud } = require('../../core/http/tenantCrud');
const { errors } = require('../../core/http/errors');
const { z, trimmed, requiredText, objectId, optionalObjectId, boolish, patchOf } = require('../../core/validation');
const { COUPON_TYPE, valuesOf } = require('../../core/constants/enums');

const nullableDate = z.union([z.coerce.date(), z.literal(''), z.null()]).optional().transform((value) => value || null);

async function assertProducts(productIds = [], businessId) {
  if (!productIds.length) return;
  const count = await Product.countDocuments({ _id: { $in: productIds }, businessId });
  if (count !== new Set(productIds.map(String)).size) throw errors.badRequest('Some products do not belong to this business.');
}

const couponBase = {
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, 'Use 3-30 letters, digits, dashes or underscores'),
  description: trimmed(300).default(''),
  type: z.enum(valuesOf(COUPON_TYPE)),
  value: z.number().positive().max(100_000_000),
  maxDiscount: z.number().positive().nullable().optional().default(null),
  minimumOrderAmount: z.number().min(0).default(0),
  startsAt: nullableDate,
  expiresAt: nullableDate,
  usageLimit: z.number().int().positive().nullable().optional().default(null),
  perCustomerLimit: z.number().int().positive().max(1000).default(1),
  productIds: z.array(objectId).max(200).default([]),
  customerIds: z.array(objectId).max(500).default([]),
  active: z.boolean().default(true)
};

const checkCoupon = (value) =>
  (value.type !== 'percentage' || value.value === undefined || value.value <= 100) &&
  (!value.startsAt || !value.expiresAt || value.startsAt < value.expiresAt);
const couponMessage = { message: 'Percentage must be at most 100 and start date must be before expiry' };

const coupons = tenantCrud({
  model: Coupon,
  resource: 'coupon',
  label: 'Coupon',
  module: 'promotions',
  readPermission: 'promotions.manage',
  writePermission: 'promotions.manage',
  createSchema: z.object(couponBase).refine(checkCoupon, couponMessage),
  updateSchema: patchOf(couponBase).refine(checkCoupon, couponMessage),
  filterSchema: z.object({ active: boolish.optional() }),
  buildFilter: (filters) => (filters.active !== undefined ? { active: filters.active } : {}),
  searchFields: ['code', 'description'],
  sortFields: ['createdAt', 'code', 'expiresAt', 'usedCount'],
  auditFields: ['code', 'type', 'value', 'maxDiscount', 'minimumOrderAmount', 'expiresAt', 'usageLimit', 'perCustomerLimit', 'active'],
  hooks: {
    beforeCreate: async (data, req) => {
      await assertProducts(data.productIds, req.tenant.businessId);
      return data;
    },
    beforeUpdate: async (data, doc, req) => {
      await assertProducts(data.productIds, req.tenant.businessId);
      const merged = { ...doc.toObject(), ...data };
      if (merged.type === 'percentage' && merged.value > 100) throw errors.badRequest('Percentage must be at most 100.');
      return data;
    }
  }
});

const promotionBase = {
  title: requiredText(120),
  subtitle: trimmed(300).default(''),
  imageUrl: z.union([z.string().trim().max(500).regex(/^(https?:\/\/|\/uploads\/)/), z.literal('')]).default(''),
  couponId: optionalObjectId,
  productIds: z.array(objectId).max(50).default([]),
  startsAt: nullableDate,
  endsAt: nullableDate,
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0)
};

async function assertPromotionRefs(data, businessId) {
  await assertProducts(data.productIds, businessId);
  if (data.couponId && !(await Coupon.exists({ _id: data.couponId, businessId }))) {
    throw errors.badRequest('Coupon not found in this business.');
  }
}

const promotions = tenantCrud({
  model: Promotion,
  resource: 'promotion',
  label: 'Promotion',
  module: 'promotions',
  readPermission: 'promotions.manage',
  writePermission: 'promotions.manage',
  createSchema: z.object(promotionBase),
  updateSchema: patchOf(promotionBase),
  searchFields: ['title', 'subtitle'],
  sortFields: ['createdAt', 'title', 'sortOrder', 'endsAt'],
  defaultSort: { sortOrder: 1, createdAt: -1 },
  auditFields: ['title', 'active', 'startsAt', 'endsAt', 'couponId'],
  hooks: {
    beforeCreate: async (data, req) => {
      await assertPromotionRefs(data, req.tenant.businessId);
      return data;
    },
    beforeUpdate: async (data, _doc, req) => {
      await assertPromotionRefs(data, req.tenant.businessId);
      return data;
    }
  }
});

module.exports = { coupons, promotions };
