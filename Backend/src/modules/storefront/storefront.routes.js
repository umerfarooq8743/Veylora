const express = require('express');
const mongoose = require('mongoose');
const { Business, Product, Category, Branch, Promotion, Review, InventoryLevel } = require('../../models');
const { ok } = require('../../core/http/response');
const { errors } = require('../../core/http/errors');
const { validate, z, objectId, pagination, boolish, escapeRegex } = require('../../core/validation');
const { parseSort } = require('../../core/utils/pagination');
const { resolveSettings } = require('../../core/settings/registry');
const { getBusinessType, BUSINESS_TYPE_KEYS } = require('../../core/config/businessTypes');
const { enabledModules } = require('../../core/middleware/tenant');
const { availableMethods } = require('../../integrations/payments');
const { openStatus } = require('../../core/utils/hours');

/**
 * Public storefront API. Only active businesses and published, non-deleted products are
 * exposed, with a minimal public projection (no costs, internal notes or creator emails).
 */
const router = express.Router();

const PUBLIC_PRODUCT_FIELDS = 'businessId name slug description categoryId images price compareAtPrice status available featured tags attributes variants optionGroups availability trackInventory rating soldCount createdBy';
const PUBLIC_BUSINESS_FIELDS = 'name slug type description logoUrl coverUrl contact address currency locale timezone status';

async function activeBusinessIds(type) {
  const filter = { status: 'active', deletedAt: null };
  if (type) filter.type = type;
  return (await Business.find(filter).select('_id').lean()).map((business) => business._id);
}

router.get(
  '/businesses',
  validate({ query: pagination.extend({ type: z.enum(BUSINESS_TYPE_KEYS).optional() }) }),
  async (req, res) => {
    const { page, limit, q, type } = req.valid.query;
    const filter = { status: 'active', deletedAt: null };
    if (type) filter.type = type;
    if (q) filter.$or = [{ name: { $regex: escapeRegex(q), $options: 'i' } }, { description: { $regex: escapeRegex(q), $options: 'i' } }];
    const [items, total] = await Promise.all([
      Business.find(filter).select(PUBLIC_BUSINESS_FIELDS).sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      Business.countDocuments(filter)
    ]);
    return ok(res, items.map((business) => ({ ...business, typeLabel: getBusinessType(business.type).label })), { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
  }
);

router.get('/businesses/:slug', validate({ params: z.object({ slug: z.string().trim().toLowerCase().max(80) }) }), async (req, res) => {
  const business = await Business.findOne({ slug: req.valid.params.slug, status: 'active', deletedAt: null });
  if (!business) throw errors.notFound('Business');
  const settings = resolveSettings(business);
  const now = new Date();
  const [categories, branches, promotions, ratingRows] = await Promise.all([
    Category.find({ businessId: business._id, active: true }).sort({ sortOrder: 1, name: 1 }).select('name slug parentId').lean(),
    Branch.find({ businessId: business._id, status: 'active' }).select('name address phone isDefault deliveryZones').lean(),
    enabledModules(business).includes('promotions')
      ? Promotion.find({
          businessId: business._id,
          active: true,
          $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }]
        }).populate('couponId', 'code description').sort({ sortOrder: 1 }).lean()
      : [],
    Review.aggregate([{ $match: { businessId: business._id, type: 'review', status: 'visible' } }, { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } }])
  ]);
  const plain = business.toObject();
  return ok(res, {
    business: Object.fromEntries(PUBLIC_BUSINESS_FIELDS.split(' ').map((key) => [key, plain[key]]).concat([['_id', plain._id]])),
    typeLabel: getBusinessType(business.type).label,
    labels: settings.advanced.labels,
    attributes: getBusinessType(business.type).attributes,
    rating: ratingRows[0] ? { average: Math.round(ratingRows[0].average * 10) / 10, count: ratingRows[0].count } : { average: 0, count: 0 },
    hours: settings.general.businessHours,
    acceptingOrders: settings.general.acceptingOrders,
    openStatus: openStatus(settings.general.businessHours, new Date(), business.timezone),
    enforceHours: settings.general.enforceHours,
    checkout: settings.checkout,
    paymentMethods: availableMethods(settings.financial.paymentMethods),
    theme: settings.appearance,
    direction: settings.localization.direction,
    categories,
    branches: branches.map((branch) => ({ ...branch, deliveryZones: branch.deliveryZones.filter((zone) => zone.active) })),
    promotions: promotions.map((promotion) => ({ ...promotion, coupon: promotion.couponId ? { code: promotion.couponId.code, description: promotion.couponId.description } : null, couponId: undefined }))
  });
});

const productQuery = pagination.extend({
  businessId: objectId.optional(),
  businessType: z.enum(BUSINESS_TYPE_KEYS).optional(),
  categoryId: objectId.optional(),
  featured: boolish.optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  dietary: z.string().trim().max(40).optional(),
  tag: z.string().trim().toLowerCase().max(40).optional()
});

/** Server-side search, filtering, sorting and pagination (fixes HomeChef filtering only the current page). */
router.get('/products', validate({ query: productQuery }), async (req, res) => {
  const { page, limit, q, sort, businessId, businessType, categoryId, featured, minPrice, maxPrice, dietary, tag } = req.valid.query;
  const businessIds = businessId ? [businessId] : await activeBusinessIds(businessType);
  if (businessId && !(await Business.exists({ _id: businessId, status: 'active', deletedAt: null }))) throw errors.notFound('Business');

  const filter = { businessId: { $in: businessIds.map((id) => new mongoose.Types.ObjectId(String(id))) }, status: 'published', deletedAt: null };
  if (categoryId) filter.categoryId = categoryId;
  if (featured !== undefined) filter.featured = featured;
  if (minPrice !== undefined || maxPrice !== undefined) filter.price = { ...(minPrice !== undefined ? { $gte: minPrice } : {}), ...(maxPrice !== undefined ? { $lte: maxPrice } : {}) };
  if (dietary) filter['attributes.dietaryLabels'] = { $regex: `^${escapeRegex(dietary)}$`, $options: 'i' };
  if (tag) filter.tags = tag;
  if (q) {
    const pattern = { $regex: escapeRegex(q), $options: 'i' };
    filter.$or = [{ name: pattern }, { description: pattern }, { tags: pattern }];
  }

  const sortSpec = parseSort(sort, ['price', 'createdAt', 'name', 'soldCount', 'rating.average'], { featured: -1, soldCount: -1, createdAt: -1 });
  const [items, total] = await Promise.all([
    Product.find(filter)
      .select(PUBLIC_PRODUCT_FIELDS)
      .sort(sortSpec)
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('businessId', 'name slug currency locale type logoUrl')
      .populate('createdBy', 'name')
      .populate('categoryId', 'name')
      .lean(),
    Product.countDocuments(filter)
  ]);

  // Stock flags (not exact counts) for tracked products at each business's default branch.
  const tracked = items.filter((item) => item.trackInventory);
  const stockMap = new Map();
  if (tracked.length) {
    const defaults = await Branch.find({ businessId: { $in: tracked.map((item) => item.businessId._id) }, isDefault: true }).select('_id businessId').lean();
    const levels = await InventoryLevel.find({ productId: { $in: tracked.map((item) => item._id) }, branchId: { $in: defaults.map((branch) => branch._id) } }).lean();
    levels.forEach((level) => stockMap.set(String(level.productId), level.onHand - level.reserved));
  }

  return ok(
    res,
    items.map((item) => ({
      ...item,
      chef: item.createdBy ? { _id: item.createdBy._id, name: item.createdBy.name } : null,
      createdBy: undefined,
      inStock: item.trackInventory ? (stockMap.get(String(item._id)) ?? 0) > 0 : true
    })),
    { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
  );
});

router.get('/products/:productId', validate({ params: z.object({ productId: objectId }) }), async (req, res) => {
  const product = await Product.findOne({ _id: req.valid.params.productId, status: 'published', deletedAt: null })
    .select(PUBLIC_PRODUCT_FIELDS)
    .populate('businessId', 'name slug currency locale type status logoUrl')
    .populate('createdBy', 'name')
    .populate('categoryId', 'name')
    .lean();
  if (!product || product.businessId?.status !== 'active') throw errors.notFound('Product');
  const reviews = await Review.find({ productId: product._id, type: 'review', status: 'visible' }).sort({ createdAt: -1 }).limit(20).populate('customerId', 'name').select('rating comment createdAt response customerId').lean();
  return ok(res, {
    ...product,
    chef: product.createdBy ? { _id: product.createdBy._id, name: product.createdBy.name } : null,
    createdBy: undefined,
    reviews: reviews.map((review) => ({ ...review, customer: { name: review.customerId?.name?.split(' ')[0] || 'Customer' }, customerId: undefined }))
  });
});

module.exports = router;
