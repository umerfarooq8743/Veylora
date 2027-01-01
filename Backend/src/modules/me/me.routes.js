const express = require('express');
const { Order, Notification, Favorite, Product, Business } = require('../../models');
const realtime = require('../realtime/realtime');
const { ok, created, noContent } = require('../../core/http/response');
const { errors } = require('../../core/http/errors');
const { validate, z, objectId, pagination, trimmed, requiredText, phone, boolish, patchOf } = require('../../core/validation');
const { limiter } = require('../../core/middleware/security');
const audit = require('../audit/audit.service');
const checkout = require('../orders/checkout.service');
const orders = require('../orders/order.service');
const reviews = require('../reviews/review.service');
const notifications = require('../notifications/notification.service');
const { avatarUpload } = require('../files/upload.routes');
const { getWorkflow } = require('../../core/config/businessTypes');
const { withStockFlags } = require('../catalog/stockFlags');
const { BUSINESS_STATUS, FULFILLMENT_TYPE, PAYMENT_METHOD, PRODUCT_STATUS, valuesOf } = require('../../core/constants/enums');

const meta = (req) => ({ ip: req.ip || '', userAgent: String(req.get('user-agent') || '').slice(0, 300) });

const address = z.object({
  label: trimmed(40).default('Home'),
  line1: requiredText(200),
  line2: trimmed(200).default(''),
  area: trimmed(100).default(''),
  city: trimmed(100).default(''),
  postalCode: trimmed(20).default(''),
  phone: z.union([phone, z.literal('')]).default(''),
  isDefault: z.boolean().default(false)
});

const cartItem = z.object({
  productId: objectId,
  variantId: objectId.nullable().optional(),
  options: z.array(objectId).max(30).default([]),
  quantity: z.number().int().min(1).max(999)
});

const cartBody = z.object({
  businessId: objectId,
  branchId: objectId.optional(),
  items: z.array(cartItem).min(1, 'Your cart is empty').max(100),
  couponCode: z.string().trim().max(30).optional().transform((value) => value || undefined),
  fulfillment: z
    .object({
      type: z.enum(valuesOf(FULFILLMENT_TYPE)),
      zoneId: objectId.optional(),
      phone: z.union([phone, z.literal('')]).optional(),
      address: z.object({ line1: trimmed(300).default(''), area: trimmed(100).default(''), city: trimmed(100).default('') }).optional()
    })
    .optional()
});

function buildMeRouter({ rateLimit = true } = {}) {
  const router = express.Router();

  // ----- Profile & preferences -----
  router.patch(
    '/profile',
    validate({
      body: z.object({
        name: requiredText(120).optional(),
        phone: z.union([phone, z.literal('')]).optional(),
        preferences: z
          .object({
            theme: z.enum(['light', 'dark', 'system']).optional(),
            locale: z.string().trim().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/).optional(),
            dashboardWidgets: z.array(z.string().max(40)).max(30).optional(),
            notifications: z.object({ inApp: z.boolean(), email: z.boolean(), orderUpdates: z.boolean(), marketing: z.boolean() }).partial().optional()
          })
          .optional()
      })
    }),
    async (req, res) => {
      const { name, phone: phoneNumber, preferences } = req.valid.body;
      const before = { name: req.user.name, phone: req.user.phone };
      if (name !== undefined) req.user.name = name;
      if (phoneNumber !== undefined) req.user.phone = phoneNumber;
      if (preferences) {
        const { notifications: notificationPrefs, ...rest } = preferences;
        Object.assign(req.user.preferences, rest);
        if (notificationPrefs) Object.assign(req.user.preferences.notifications, notificationPrefs);
      }
      await req.user.save();
      await audit.record(audit.contextFromRequest(req), { action: 'user.profile_updated', resourceType: 'user', resourceId: req.user._id, before, after: { name: req.user.name, phone: req.user.phone } });
      return ok(res, req.user.toPublic());
    }
  );

  router.use('/avatar', avatarUpload);

  // ----- Addresses -----
  router.post('/addresses', validate({ body: address }), async (req, res) => {
    if (req.user.addresses.length >= 10) throw errors.badRequest('You can save up to 10 addresses.');
    const data = req.valid.body;
    if (data.isDefault || req.user.addresses.length === 0) {
      req.user.addresses.forEach((item) => { item.isDefault = false; });
      data.isDefault = true;
    }
    req.user.addresses.push(data);
    await req.user.save();
    return created(res, req.user.addresses);
  });

  router.patch('/addresses/:addressId', validate({ params: z.object({ addressId: objectId }), body: patchOf(address.shape) }), async (req, res) => {
    const item = req.user.addresses.id(req.valid.params.addressId);
    if (!item) throw errors.notFound('Address');
    if (req.valid.body.isDefault) req.user.addresses.forEach((other) => { other.isDefault = false; });
    item.set(req.valid.body);
    await req.user.save();
    return ok(res, req.user.addresses);
  });

  router.delete('/addresses/:addressId', validate({ params: z.object({ addressId: objectId }) }), async (req, res) => {
    const item = req.user.addresses.id(req.valid.params.addressId);
    if (!item) throw errors.notFound('Address');
    const wasDefault = item.isDefault;
    item.deleteOne();
    if (wasDefault && req.user.addresses[0]) req.user.addresses[0].isDefault = true;
    await req.user.save();
    return ok(res, req.user.addresses);
  });

  // ----- Cart & checkout -----
  router.post('/cart/quote', validate({ body: cartBody }), async (req, res) => {
    const quote = await checkout.buildQuote({ ...req.valid.body, customerId: req.user._id });
    return ok(res, quote.response);
  });

  router.post(
    '/checkout',
    limiter({ windowMinutes: 10, limit: 30, enabled: rateLimit }),
    validate({
      body: cartBody.extend({
        paymentMethod: z.enum(valuesOf(PAYMENT_METHOD)),
        notes: trimmed(1000).default(''),
        idempotencyKey: z.string().trim().regex(/^[A-Za-z0-9-]{8,80}$/).optional()
      })
    }),
    async (req, res) => {
      const result = await checkout.placeOrder(req.user, req.valid.body, meta(req));
      return res.status(result.replayed ? 200 : 201).json({ success: true, data: result.order, meta: { replayed: result.replayed } });
    }
  );

  // ----- Orders -----
  router.get(
    '/orders',
    validate({ query: pagination.extend({ status: z.string().trim().max(40).regex(/^[a-z_]+$/).optional() }) }),
    async (req, res) => {
      const { page, limit, status } = req.valid.query;
      const filter = { customerId: req.user._id, ...(status ? { status } : {}) };
      const [items, total] = await Promise.all([
        Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).select('-internalNotes').populate('businessId', 'name slug logoUrl').lean(),
        Order.countDocuments(filter)
      ]);
      return ok(res, items, { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
    }
  );

  router.get('/orders/:orderId', validate({ params: z.object({ orderId: objectId }) }), async (req, res) => {
    const order = await Order.findOne({ _id: req.valid.params.orderId, customerId: req.user._id })
      .select('-internalNotes -statusHistory.by')
      .populate('businessId', 'name slug logoUrl contact type')
      .populate('branchId', 'name phone address')
      .lean();
    if (!order) throw errors.notFound('Order');
    const workflow = getWorkflow(order.businessId);
    const business = await Business.findById(order.businessId?._id).select('type settings').lean();
    return ok(res, { ...order, canCancel: Boolean(business) && orders.canCustomerCancel(business, order), workflow: { statuses: workflow.statuses, transitions: workflow.transitions, deliveryOnly: workflow.deliveryOnly } });
  });

  router.post(
    '/orders/:orderId/cancel',
    validate({ params: z.object({ orderId: objectId }), body: z.object({ reason: trimmed(500).default('') }) }),
    async (req, res) => ok(res, await orders.customerCancel(req.user, req.valid.params.orderId, req.valid.body.reason, meta(req)))
  );

  // ----- Reviews & reports -----
  router.post(
    '/reviews',
    limiter({ windowMinutes: 60, limit: 30, enabled: rateLimit }),
    validate({ body: z.object({ productId: objectId, rating: z.number().int().min(1).max(5), comment: trimmed(2000).default('') }) }),
    async (req, res) => created(res, await reviews.upsertReview(req.user, req.valid.body, meta(req)))
  );

  router.post(
    '/reports',
    limiter({ windowMinutes: 60, limit: 10, enabled: rateLimit }),
    validate({ body: z.object({ businessId: objectId, orderId: objectId.optional(), message: requiredText(2000) }) }),
    async (req, res) => created(res, await reviews.submitReport(req.user, req.valid.body, meta(req)))
  );

  // ----- Favorites (saved products) -----
  router.get('/favorites', async (req, res) => {
    const favorites = await Favorite.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(200).lean();
    const products = await Product.find({ _id: { $in: favorites.map((favorite) => favorite.productId) }, status: PRODUCT_STATUS.PUBLISHED, deletedAt: null })
      .select('businessId name slug description images price compareAtPrice available variants optionGroups attributes rating trackInventory featured categoryId')
      .populate('businessId', 'name slug currency locale status logoUrl')
      .populate('categoryId', 'name')
      .lean();
    const visible = new Map(products.filter((product) => product.businessId?.status === BUSINESS_STATUS.ACTIVE).map((product) => [String(product._id), product]));
    const items = await withStockFlags(favorites.map((favorite) => visible.get(String(favorite.productId))).filter(Boolean));
    return ok(res, { ids: favorites.map((favorite) => favorite.productId), items });
  });

  router.put('/favorites/:productId', validate({ params: z.object({ productId: objectId }) }), async (req, res) => {
    const product = await Product.exists({ _id: req.valid.params.productId, status: PRODUCT_STATUS.PUBLISHED, deletedAt: null });
    if (!product) throw errors.notFound('Product');
    await Favorite.updateOne({ userId: req.user._id, productId: req.valid.params.productId }, { $setOnInsert: { userId: req.user._id, productId: req.valid.params.productId } }, { upsert: true });
    return noContent(res);
  });

  router.delete('/favorites/:productId', validate({ params: z.object({ productId: objectId }) }), async (req, res) => {
    await Favorite.deleteOne({ userId: req.user._id, productId: req.valid.params.productId });
    return noContent(res);
  });

  // ----- Live updates (Server-Sent Events) -----
  router.use('/stream', realtime.router);

  // ----- Notifications -----
  router.get('/notifications', validate({ query: pagination.extend({ unread: boolish.optional() }) }), async (req, res) => {
    const result = await notifications.listForUser(req.user._id, req.valid.query);
    return ok(res, result.items, result.meta);
  });

  router.post('/notifications/read', validate({ body: z.object({ ids: z.array(objectId).max(200).optional() }) }), async (req, res) =>
    ok(res, { updated: await notifications.markRead(req.user._id, req.valid.body.ids) })
  );

  router.delete('/notifications', async (req, res) => {
    await Notification.deleteMany({ userId: req.user._id, readAt: { $ne: null } });
    return noContent(res);
  });

  return router;
}

module.exports = { buildMeRouter };
