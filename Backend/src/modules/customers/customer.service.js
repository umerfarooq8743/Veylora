const { CustomerProfile, Order, Review } = require('../../models');
const { errors } = require('../../core/http/errors');
const { resolveSettings } = require('../../core/settings/registry');
const { searchFilter, parseSort, paginate } = require('../../core/utils/pagination');
const { toCsv } = require('../../core/utils/csv');
const { roundMoney } = require('../../core/utils/money');
const audit = require('../audit/audit.service');

async function recordOrderPlaced(order) {
  await CustomerProfile.updateOne(
    { businessId: order.businessId, customerId: order.customerId },
    {
      $set: { name: order.customer.name, email: order.customer.email, ...(order.customer.phone ? { phone: order.customer.phone } : {}) },
      $inc: { orderCount: 1, totalSpent: order.pricing.total },
      $min: { firstOrderAt: order.createdAt },
      $max: { lastOrderAt: order.createdAt }
    },
    { upsert: true }
  );
}

async function recordOrderCancelled(order) {
  await CustomerProfile.updateOne(
    { businessId: order.businessId, customerId: order.customerId },
    { $inc: { orderCount: -1, totalSpent: -order.pricing.total } }
  );
  await CustomerProfile.updateOne(
    { businessId: order.businessId, customerId: order.customerId, $or: [{ orderCount: { $lt: 0 } }, { totalSpent: { $lt: 0 } }] },
    { $max: { orderCount: 0, totalSpent: 0 } }
  );
}

/** Awards loyalty points on completion when enabled in Settings → Customers. */
async function awardLoyalty(business, order) {
  const settings = resolveSettings(business).customers;
  if (!settings.loyaltyEnabled || order.loyaltyPointsAwarded > 0) return 0;
  const points = Math.floor(order.pricing.total * settings.pointsPerCurrencyUnit);
  if (points <= 0) return 0;
  await CustomerProfile.updateOne({ businessId: order.businessId, customerId: order.customerId }, { $inc: { loyaltyPoints: points } });
  await Order.updateOne({ _id: order._id }, { loyaltyPointsAwarded: points });
  return points;
}

async function isBlocked(businessId, customerId) {
  return Boolean(await CustomerProfile.exists({ businessId, customerId, status: 'blocked' }));
}

/** @returns {import('../../types').MongoFilter} */
function segmentFilter(segment, business) {
  const threshold = resolveSettings(business).customers.repeatCustomerThreshold;
  switch (segment) {
    case 'new':
      return { orderCount: { $lte: 1 } };
    case 'repeat':
      return { orderCount: { $gte: threshold } };
    case 'inactive':
      return { lastOrderAt: { $lt: new Date(Date.now() - 60 * 24 * 3600 * 1000) } };
    case 'blocked':
      return { status: 'blocked' };
    default:
      return {};
  }
}

function withDerived(profile, business) {
  const threshold = resolveSettings(business).customers.repeatCustomerThreshold;
  return {
    ...profile,
    averageOrderValue: profile.orderCount > 0 ? roundMoney(profile.totalSpent / profile.orderCount) : 0,
    isRepeat: profile.orderCount >= threshold
  };
}

async function list(tenant, { page, limit, q, sort, segment, tag }) {
  /** @type {import('../../types').MongoFilter} */
  const filter = { businessId: tenant.businessId, ...searchFilter(q, ['name', 'email', 'phone']), ...segmentFilter(segment, tenant.business) };
  if (tag) filter.tags = tag.toLowerCase();
  const result = await paginate(CustomerProfile, filter, {
    page,
    limit,
    sort: parseSort(sort, ['totalSpent', 'orderCount', 'lastOrderAt', 'name', 'createdAt'], { lastOrderAt: -1 })
  });
  return { items: result.items.map((profile) => withDerived(profile, tenant.business)), meta: result.meta };
}

async function get(tenant, customerId) {
  const profile = await CustomerProfile.findOne({ businessId: tenant.businessId, customerId }).populate('notes.by', 'name').lean();
  if (!profile) throw errors.notFound('Customer');
  const [orders, reviews] = await Promise.all([
    Order.find({ businessId: tenant.businessId, customerId, ...tenant.branchFilter() })
      .sort({ createdAt: -1 })
      .limit(20)
      .select('orderNumber status pricing.total createdAt payment.status fulfillment.type')
      .lean(),
    Review.find({ businessId: tenant.businessId, customerId }).sort({ createdAt: -1 }).limit(20).populate('productId', 'name').lean()
  ]);
  return { ...withDerived(profile, tenant.business), orders, reviews };
}

async function update(tenant, customerId, input, ctx) {
  const profile = await CustomerProfile.findOne({ businessId: tenant.businessId, customerId });
  if (!profile) throw errors.notFound('Customer');
  const before = { status: profile.status, tags: [...profile.tags] };
  if (input.status) profile.status = input.status;
  if (input.tags) profile.tags = [...new Set(input.tags)];
  if (input.note) profile.notes.push({ text: input.note, by: ctx.actorId });
  await profile.save();
  await audit.record(ctx, {
    action: 'customer.updated',
    resourceType: 'customer',
    resourceId: customerId,
    before,
    after: { status: profile.status, tags: profile.tags, noteAdded: Boolean(input.note) }
  });
  return get(tenant, customerId);
}

async function exportCsv(tenant) {
  const profiles = await CustomerProfile.find({ businessId: tenant.businessId }).sort({ totalSpent: -1 }).limit(50_000).lean();
  return toCsv(
    [
      { label: 'Name', value: (p) => p.name },
      { label: 'Email', value: (p) => p.email },
      { label: 'Phone', value: (p) => p.phone },
      { label: 'Status', value: (p) => p.status },
      { label: 'Orders', value: (p) => p.orderCount },
      { label: 'Total spent', value: (p) => p.totalSpent },
      { label: 'Average order', value: (p) => (p.orderCount ? roundMoney(p.totalSpent / p.orderCount) : 0) },
      { label: 'Loyalty points', value: (p) => p.loyaltyPoints },
      { label: 'Tags', value: (p) => p.tags.join(';') },
      { label: 'First order', value: (p) => p.firstOrderAt },
      { label: 'Last order', value: (p) => p.lastOrderAt }
    ],
    profiles
  );
}

module.exports = { recordOrderPlaced, recordOrderCancelled, awardLoyalty, isBlocked, list, get, update, exportCsv };
