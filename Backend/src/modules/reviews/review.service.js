const mongoose = require('mongoose');
const { Review, Product, Order, Business } = require('../../models');
const { errors } = require('../../core/http/errors');
const { paginate } = require('../../core/utils/pagination');
const audit = require('../audit/audit.service');
const bus = require('../../core/events/bus');

async function refreshProductRating(productId) {
  const [stats] = await Review.aggregate([
    { $match: { productId: new mongoose.Types.ObjectId(String(productId)), type: 'review', status: 'visible' } },
    { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  await Product.updateOne(
    { _id: productId },
    { rating: { average: stats ? Math.round(stats.average * 10) / 10 : 0, count: stats?.count || 0 } }
  );
}

/**
 * One review per customer per product (upsert), restricted to customers with a completed
 * order containing the product. Replaces HomeChef's overwrite-the-rating behaviour.
 */
async function upsertReview(user, { productId, rating, comment }, meta) {
  const product = await Product.findOne({ _id: productId, deletedAt: null }).lean();
  if (!product) throw errors.notFound('Product');
  const order = await Order.findOne({ customerId: user._id, 'items.productId': product._id, status: 'completed' }).sort({ createdAt: -1 }).lean();
  if (!order) throw errors.forbidden('You can review items from your completed orders.', 'REVIEW_NOT_ELIGIBLE');

  const review = await Review.findOneAndUpdate(
    { productId: product._id, customerId: user._id, type: 'review' },
    { $set: { businessId: product.businessId, orderId: order._id, rating, comment, status: 'visible' } },
    { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
  );
  await refreshProductRating(product._id);
  await audit.record({ actorId: user._id, actorName: user.name, businessId: product.businessId, ...meta }, { action: 'review.submitted', resourceType: 'review', resourceId: review._id, after: { productId, rating } });
  bus.emit('review.created', { reviewId: review._id, businessId: product.businessId });
  return review;
}

async function submitReport(user, { businessId, message, orderId }, meta) {
  const business = await Business.findOne({ _id: businessId, deletedAt: null }).lean();
  if (!business) throw errors.notFound('Business');
  if (orderId && !(await Order.exists({ _id: orderId, customerId: user._id, businessId }))) throw errors.notFound('Order');
  const review = await Review.create({ businessId, customerId: user._id, orderId: orderId || null, type: 'report', comment: message });
  await audit.record({ actorId: user._id, actorName: user.name, businessId, ...meta }, { action: 'report.submitted', resourceType: 'review', resourceId: review._id });
  bus.emit('review.created', { reviewId: review._id, businessId, report: true });
  return review;
}

async function listForBusiness(tenant, { page, limit, type, status, productId }) {
  const filter = { businessId: tenant.businessId };
  if (type) filter.type = type;
  if (status) filter.status = status;
  if (productId) filter.productId = productId;
  return paginate(Review, filter, {
    page,
    limit,
    sort: { createdAt: -1 },
    populate: [
      { path: 'customerId', select: 'name' },
      { path: 'productId', select: 'name' },
      { path: 'response.by', select: 'name' }
    ]
  });
}

async function moderate(tenant, reviewId, { status, response }, ctx) {
  const review = await Review.findOne({ _id: reviewId, businessId: tenant.businessId });
  if (!review) throw errors.notFound('Review');
  const before = { status: review.status, response: review.response?.text };
  if (status) review.status = status;
  if (response !== undefined) review.response = { text: response, by: ctx.actorId, at: new Date() };
  await review.save();
  if (review.productId && status) await refreshProductRating(review.productId);
  await audit.record(ctx, { action: 'review.moderated', resourceType: 'review', resourceId: review._id, before, after: { status: review.status, response: review.response?.text } });
  return review;
}

module.exports = { upsertReview, submitReport, listForBusiness, moderate, refreshProductRating };
