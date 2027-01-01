const mongoose = require('mongoose');
const { Business, Branch, Product, Coupon, CouponRedemption, Order, Payment } = require('../../models');
const { nextSequence } = require('../../models/Counter');
const { errors } = require('../../core/http/errors');
const { resolveSettings } = require('../../core/settings/registry');
const { enabledModules } = require('../../core/middleware/tenant');
const { toMinor, fromMinor } = require('../../core/utils/money');
const { availableMethods, providerForMethod } = require('../../integrations/payments');
const inventory = require('../inventory/inventory.service');
const customers = require('../customers/customer.service');
const audit = require('../audit/audit.service');
const bus = require('../../core/events/bus');
const { logger } = require('../../core/logger');
const { priceLine, evaluateCoupon, calculateTotals, isWithinSchedule } = require('./pricing');
const { openStatus } = require('../../core/utils/hours');
const { BRANCH_STATUS, BUSINESS_STATUS, FULFILLMENT_TYPE, INVENTORY_STATE, ORDER_STATUS, PAYMENT_EVENT, PAYMENT_STATUS, PRODUCT_STATUS, REDEMPTION_STATUS } = require('../../core/constants/enums');

const COUPON_MESSAGES = {
  inactive: 'This coupon is not active.',
  not_started: 'This coupon is not active yet.',
  expired: 'This coupon has expired.',
  usage_limit_reached: 'This coupon has reached its usage limit.',
  already_used: 'You have already used this coupon.',
  not_eligible: 'This coupon is not available for your account.',
  minimum_not_met: 'Your order does not meet the minimum amount for this coupon.',
  no_eligible_items: 'This coupon does not apply to the items in your cart.',
  not_found: 'This coupon code is not valid.'
};

const UNAVAILABLE_MESSAGES = {
  not_found: 'This item is no longer available.',
  unavailable: 'This item is currently unavailable.',
  out_of_schedule: 'This item is not available at this time.',
  out_of_stock: 'Not enough stock for the requested quantity.',
  invalid_quantity: 'Choose a quantity between 1 and 999.',
  variant_required: 'Choose a size or variant.',
  invalid_variant: 'The selected variant is no longer available.',
  invalid_option: 'A selected option is no longer available.',
  option_required: 'A required option is missing.',
  too_many_options: 'Too many options selected.'
};

async function loadBusiness(businessId) {
  const business = await Business.findOne({ _id: businessId, deletedAt: null });
  if (!business || business.status !== BUSINESS_STATUS.ACTIVE) throw errors.notFound('Business');
  if (!enabledModules(business).includes('orders')) throw errors.forbidden('This business is not accepting online orders.', 'ORDERS_DISABLED');
  return business;
}

async function loadBranch(business, branchId) {
  const filter = { businessId: business._id, status: BRANCH_STATUS.ACTIVE };
  if (branchId) filter._id = branchId;
  else filter.isDefault = true;
  const branch = (await Branch.findOne(filter).lean()) || (!branchId ? await Branch.findOne({ businessId: business._id, status: BRANCH_STATUS.ACTIVE }).lean() : null);
  if (!branch) throw errors.badRequest('The selected branch is not available.');
  return branch;
}

/**
 * Builds an authoritative quote from current catalog data. Client-sent prices are never
 * read; only product ids, variant/option ids and quantities are taken from the cart.
 */
async function buildQuote({ businessId, branchId, items, couponCode, fulfillment, customerId }) {
  const business = await loadBusiness(businessId);
  const branch = await loadBranch(business, branchId);
  const settings = resolveSettings(business);
  const issues = [];

  if (!settings.general.acceptingOrders) issues.push({ code: 'not_accepting_orders', message: `${business.name} is not accepting orders right now.` });
  const hours = openStatus(settings.general.businessHours, new Date(), business.timezone);
  if (settings.general.enforceHours && !hours.open) {
    const when = hours.opensAt ? ` Opens ${hours.opensDay === 'today' ? 'today' : hours.opensDay} at ${hours.opensAt}.` : '';
    issues.push({ code: 'closed_now', message: `${business.name} is closed right now.${when}` });
  }

  const productIds = [...new Set(items.map((item) => String(item.productId)))].filter((id) => mongoose.isValidObjectId(id));
  const products = await Product.find({ _id: { $in: productIds }, businessId: business._id, status: PRODUCT_STATUS.PUBLISHED, deletedAt: null }).lean();
  const productMap = new Map(products.map((product) => [String(product._id), product]));
  const stock = await inventory.availabilityAt(business._id, branch._id, products.filter((p) => p.trackInventory).map((p) => p._id));
  const requestedPerProduct = new Map();
  items.forEach((item) => requestedPerProduct.set(String(item.productId), (requestedPerProduct.get(String(item.productId)) || 0) + item.quantity));

  const lines = [];
  const unavailable = [];
  for (const [index, item] of items.entries()) {
    const product = productMap.get(String(item.productId));
    const reject = (reason, extra = {}) => unavailable.push({ index, productId: item.productId, name: product?.name, reason, message: UNAVAILABLE_MESSAGES[reason], ...extra });
    if (!product) { reject('not_found'); continue; }
    if (!product.available) { reject('unavailable'); continue; }
    if (!isWithinSchedule(product.availability, new Date(), business.timezone)) { reject('out_of_schedule'); continue; }
    if (product.trackInventory && !settings.inventory.allowNegativeStock) {
      const available = stock.get(String(product._id)) ?? 0;
      if (requestedPerProduct.get(String(product._id)) > available) { reject('out_of_stock', { available: Math.max(0, available) }); continue; }
    }
    const priced = priceLine(product, item);
    if (!priced.ok) { reject(priced.reason, priced.group ? { group: priced.group } : {}); continue; }
    lines.push({
      // Position in the request, so the cart can match lines that differ only by options.
      index,
      productId: product._id,
      variantId: priced.variant?._id || null,
      name: product.name,
      variantName: priced.variant?.name || '',
      sku: priced.variant?.sku || product.sku || '',
      imageUrl: product.images?.[0]?.url || '',
      options: priced.options,
      unitPrice: priced.unitPrice,
      quantity: item.quantity,
      lineTotal: priced.lineTotal,
      lineMinor: priced.lineMinor,
      trackInventory: product.trackInventory,
      createdBy: product.createdBy || null
    });
  }

  // Fulfillment
  const type = fulfillment?.type || (settings.checkout.allowDelivery ? FULFILLMENT_TYPE.DELIVERY : FULFILLMENT_TYPE.PICKUP);
  if (type === FULFILLMENT_TYPE.DELIVERY && !settings.checkout.allowDelivery) issues.push({ code: 'delivery_disabled', message: 'Delivery is not available for this business.' });
  if (type === FULFILLMENT_TYPE.PICKUP && !settings.checkout.allowPickup) issues.push({ code: 'pickup_disabled', message: 'Pickup is not available for this business.' });

  let deliveryFeeMinor = 0;
  let zone = null;
  let estimateMinutes = settings.delivery.defaultEstimateMinutes;
  const activeZones = (branch.deliveryZones || []).filter((item) => item.active);
  if (type === FULFILLMENT_TYPE.DELIVERY) {
    if (fulfillment?.zoneId) {
      zone = activeZones.find((item) => String(item._id) === String(fulfillment.zoneId));
      if (!zone) issues.push({ code: 'invalid_zone', message: 'The selected delivery zone is not available.' });
    } else if (activeZones.length > 0) {
      issues.push({ code: 'zone_required', message: 'Choose a delivery zone.' });
    }
    deliveryFeeMinor = toMinor(zone ? zone.fee : settings.delivery.defaultFee);
    if (zone?.estimatedMinutes) estimateMinutes = zone.estimatedMinutes;
  }

  const subtotalMinor = lines.reduce((sum, line) => sum + line.lineMinor, 0);

  // Coupon
  let couponResult = null;
  let coupon = null;
  if (couponCode) {
    coupon = await Coupon.findOne({ businessId: business._id, code: couponCode.trim().toUpperCase() }).lean();
    if (!coupon) {
      couponResult = { code: couponCode.toUpperCase(), valid: false, reason: 'not_found', message: COUPON_MESSAGES.not_found, discount: 0 };
    } else {
      const customerRedemptions = customerId ? await CouponRedemption.countDocuments({ couponId: coupon._id, customerId, status: REDEMPTION_STATUS.ACTIVE }) : 0;
      const evaluation = evaluateCoupon(coupon, { lines, subtotalMinor, customerId, customerRedemptions });
      couponResult = {
        code: coupon.code,
        valid: evaluation.valid,
        reason: evaluation.reason,
        message: evaluation.valid ? coupon.description || 'Coupon applied.' : COUPON_MESSAGES[evaluation.reason],
        discount: fromMinor(evaluation.discountMinor),
        discountMinor: evaluation.discountMinor
      };
    }
  }

  const pricing = calculateTotals({
    lines,
    discountMinor: couponResult?.valid ? couponResult.discountMinor : 0,
    tax: business.tax,
    deliveryFeeMinor,
    freeDeliveryThresholdMinor: type === FULFILLMENT_TYPE.DELIVERY ? toMinor(settings.delivery.freeDeliveryThreshold) : 0
  });

  const minimum = Math.max(settings.orders.minimumOrderAmount, zone?.minimumOrder || 0);
  if (lines.length && pricing.subtotal < minimum) {
    issues.push({ code: 'minimum_order', message: `The minimum order is ${minimum} ${business.currency}.` });
  }
  if (!lines.length && !unavailable.length) issues.push({ code: 'empty_cart', message: 'Your cart is empty.' });

  return {
    business,
    branch,
    settings,
    coupon,
    lines,
    response: {
      business: { _id: business._id, name: business.name, slug: business.slug, currency: business.currency, locale: business.locale },
      branch: { _id: branch._id, name: branch.name },
      lines: lines.map(({ lineMinor, ...line }) => line),
      unavailable,
      coupon: couponResult && { code: couponResult.code, valid: couponResult.valid, message: couponResult.message, discount: couponResult.discount },
      fulfillment: {
        type,
        zone: zone ? { _id: zone._id, name: zone.name, fee: zone.fee } : null,
        zones: activeZones.map((item) => ({ _id: item._id, name: item.name, fee: item.fee, minimumOrder: item.minimumOrder, estimatedMinutes: item.estimatedMinutes })),
        estimateMinutes,
        allowDelivery: settings.checkout.allowDelivery,
        allowPickup: settings.checkout.allowPickup
      },
      pricing: { currency: business.currency, ...pricing, totalMinor: undefined },
      paymentMethods: availableMethods(settings.financial.paymentMethods),
      allowOrderNotes: settings.checkout.allowOrderNotes,
      openStatus: hours,
      requirePhone: settings.orders.requireCustomerPhone,
      issues,
      canCheckout: lines.length > 0 && unavailable.length === 0 && issues.length === 0 && (!couponResult || couponResult.valid)
    }
  };
}

async function claimCoupon(coupon, customerId, orderId, discountMinor) {
  const claimed = await Coupon.findOneAndUpdate(
    { _id: coupon._id, active: true, $or: [{ usageLimit: null }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }] },
    { $inc: { usedCount: 1 } },
    { returnDocument: 'after' }
  );
  if (!claimed) throw errors.conflict(COUPON_MESSAGES.usage_limit_reached, 'COUPON_INVALID');
  const redemption = await CouponRedemption.create({ businessId: coupon.businessId, couponId: coupon._id, customerId, orderId, discount: fromMinor(discountMinor) });
  // Re-count after inserting so two parallel checkouts cannot both pass the per-customer limit.
  const count = await CouponRedemption.countDocuments({ couponId: coupon._id, customerId, status: REDEMPTION_STATUS.ACTIVE, createdAt: { $lte: redemption.createdAt } });
  if (count > (coupon.perCustomerLimit || 1)) {
    await releaseCoupon(coupon._id, orderId);
    throw errors.conflict(COUPON_MESSAGES.already_used, 'COUPON_INVALID');
  }
}

async function releaseCoupon(couponId, orderId) {
  const result = await CouponRedemption.updateOne({ couponId, orderId, status: REDEMPTION_STATUS.ACTIVE }, { status: REDEMPTION_STATUS.VOID });
  if (result.modifiedCount) await Coupon.updateOne({ _id: couponId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
}

async function placeOrder(user, input, meta) {
  if (input.idempotencyKey) {
    const existing = await Order.findOne({ customerId: user._id, idempotencyKey: input.idempotencyKey }).lean();
    if (existing) return { order: existing, replayed: true };
  }

  const quote = await buildQuote({ ...input, customerId: user._id });
  const { business, branch, settings, response, lines, coupon } = quote;
  if (!response.canCheckout) {
    throw errors.conflict('Your cart needs attention before checkout.', 'CHECKOUT_INVALID', {
      unavailable: response.unavailable,
      issues: response.issues,
      coupon: response.coupon
    });
  }
  if (await customers.isBlocked(business._id, user._id)) throw errors.forbidden('You cannot place orders with this business.', 'CUSTOMER_BLOCKED');

  const paymentMethod = input.paymentMethod;
  if (!response.paymentMethods.includes(paymentMethod)) throw errors.badRequest('This payment method is not available.');
  const provider = providerForMethod(paymentMethod);

  const phone = input.fulfillment?.phone || user.phone || '';
  if (settings.orders.requireCustomerPhone && !phone) throw errors.validation([{ path: 'fulfillment.phone', message: 'Phone number is required' }]);
  if (response.fulfillment.type === FULFILLMENT_TYPE.DELIVERY && !input.fulfillment?.address?.line1) {
    throw errors.validation([{ path: 'fulfillment.address.line1', message: 'Delivery address is required' }]);
  }

  const orderId = new mongoose.Types.ObjectId();
  const discountMinor = toMinor(response.coupon?.valid ? response.coupon.discount : 0);
  let couponClaimed = false;
  let stockReserved = false;
  let orderCreated = false;
  let profileRecorded = false;

  try {
    if (coupon && response.coupon?.valid) {
      await claimCoupon(coupon, user._id, orderId, discountMinor);
      couponClaimed = true;
    }
    stockReserved = await inventory.reserveForOrder(business, branch._id, lines, orderId);
    await provider.initiate({ amount: response.pricing.total, currency: business.currency });

    const sequence = await nextSequence(`order:${business._id}`);
    const now = new Date();
    const order = await Order.create({
      _id: orderId,
      businessId: business._id,
      branchId: branch._id,
      sequence,
      orderNumber: `${settings.orders.numberPrefix}-${String(sequence).padStart(5, '0')}`,
      customerId: user._id,
      customer: { name: user.name, email: user.email, phone },
      items: lines.map(({ lineMinor, index, ...line }) => line),
      pricing: {
        currency: business.currency,
        subtotal: response.pricing.subtotal,
        discountTotal: response.pricing.discountTotal,
        taxTotal: response.pricing.taxTotal,
        taxInclusive: response.pricing.taxInclusive,
        taxRate: response.pricing.taxRate,
        deliveryFee: response.pricing.deliveryFee,
        total: response.pricing.total
      },
      coupon: response.coupon?.valid ? { couponId: coupon._id, code: coupon.code } : { couponId: null, code: null },
      fulfillment: {
        type: response.fulfillment.type,
        address: response.fulfillment.type === FULFILLMENT_TYPE.DELIVERY ? input.fulfillment.address : {},
        zoneName: response.fulfillment.zone?.name || '',
        estimatedReadyAt: new Date(now.getTime() + response.fulfillment.estimateMinutes * 60 * 1000)
      },
      payment: { method: paymentMethod, status: PAYMENT_STATUS.PENDING },
      status: ORDER_STATUS.PENDING,
      statusHistory: [{ status: ORDER_STATUS.PENDING, at: now, by: user._id, note: 'Order placed' }],
      notes: settings.checkout.allowOrderNotes ? input.notes || '' : '',
      inventoryState: stockReserved ? INVENTORY_STATE.RESERVED : INVENTORY_STATE.NONE,
      idempotencyKey: input.idempotencyKey || null
    });
    orderCreated = true;

    await Payment.create({
      businessId: business._id,
      orderId: order._id,
      customerId: user._id,
      provider: provider.key,
      method: paymentMethod,
      amount: order.pricing.total,
      currency: business.currency,
      status: PAYMENT_STATUS.PENDING,
      reference: order.orderNumber,
      events: [{ type: PAYMENT_EVENT.CREATED, amount: order.pricing.total, by: user._id }]
    });
    await customers.recordOrderPlaced(order);
    profileRecorded = true;
    await audit.record(
      { actorId: user._id, actorName: user.name, actorEmail: user.email, businessId: business._id, ...meta },
      { action: 'order.created', resourceType: 'order', resourceId: order._id, branchId: branch._id, after: { orderNumber: order.orderNumber, total: order.pricing.total, items: order.items.length, coupon: order.coupon.code } }
    );
    bus.emit('order.placed', { orderId: order._id, businessId: business._id });

    if (settings.orders.autoConfirm) {
      const { transition } = require('./order.service');
      try {
        await transition({ business, isSystem: true }, null, order._id, { status: ORDER_STATUS.CONFIRMED, note: 'Automatically confirmed' });
      } catch (confirmError) {
        // The order is valid and stays pending; staff can confirm it manually.
        logger.error('Auto-confirm failed', { orderId: order._id, error: confirmError });
      }
    }
    return { order: await Order.findById(order._id).lean(), replayed: false };
  } catch (error) {
    if (orderCreated) {
      if (profileRecorded) await customers.recordOrderCancelled({ businessId: business._id, customerId: user._id, pricing: response.pricing });
      await Promise.all([Order.deleteOne({ _id: orderId }), Payment.deleteOne({ orderId })]);
    }
    if (stockReserved) await inventory.releaseForOrder(business, { _id: orderId, branchId: branch._id, items: lines }, user._id);
    if (couponClaimed) await releaseCoupon(coupon._id, orderId);
    if (error?.code === 11000 && input.idempotencyKey) {
      const existing = await Order.findOne({ customerId: user._id, idempotencyKey: input.idempotencyKey }).lean();
      if (existing) return { order: existing, replayed: true };
    }
    throw error;
  }
}

module.exports = { buildQuote, placeOrder, releaseCoupon, COUPON_MESSAGES };
