const mongoose = require('mongoose');
const { Order, CustomerProfile, InventoryLevel, AuditLog, Review, Business, User, Payment } = require('../../models');
const { resolveSettings } = require('../../core/settings/registry');
const { roundMoney } = require('../../core/utils/money');

const oid = (value) => new mongoose.Types.ObjectId(String(value));
const DAY = 24 * 3600 * 1000;
const REVENUE_EXCLUDED = ['cancelled'];

/** Normalises the requested range; defaults to the last 30 days. Max 366 days. */
function resolveRange({ from, to }) {
  const end = to ? new Date(to) : new Date();
  let start = from ? new Date(from) : new Date(end.getTime() - 29 * DAY);
  if (end.getTime() - start.getTime() > 366 * DAY) start = new Date(end.getTime() - 366 * DAY);
  if (start > end) start = new Date(end.getTime() - DAY);
  const length = end.getTime() - start.getTime();
  return { from: start, to: end, previous: { from: new Date(start.getTime() - length), to: start } };
}

function dayKeys(from, to, timezone) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const keys = [];
  const seen = new Set();
  for (let t = from.getTime(); t <= to.getTime() + DAY; t += DAY / 2) {
    const key = format.format(new Date(Math.min(t, to.getTime())));
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

async function summarise(match) {
  const [row] = await Order.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        orders: { $sum: 1 },
        revenue: { $sum: { $cond: [{ $in: ['$status', REVENUE_EXCLUDED] }, 0, '$pricing.total'] } },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
        customers: { $addToSet: '$customerId' },
        discounts: { $sum: { $cond: [{ $in: ['$status', REVENUE_EXCLUDED] }, 0, '$pricing.discountTotal'] } }
      }
    }
  ]);
  const orders = row?.orders || 0;
  const revenue = roundMoney(row?.revenue || 0);
  const billable = orders - (row?.cancelled || 0);
  return {
    orders,
    revenue,
    completed: row?.completed || 0,
    cancelled: row?.cancelled || 0,
    pending: orders - (row?.completed || 0) - (row?.cancelled || 0),
    customers: row?.customers?.length || 0,
    discounts: roundMoney(row?.discounts || 0),
    averageOrderValue: billable > 0 ? roundMoney(revenue / billable) : 0
  };
}

const change = (current, previous) => (previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : current > 0 ? null : 0);

/**
 * Business dashboard. All figures are aggregated from orders, inventory, customers and
 * audit records for the requested range and the member's branch scope.
 */
async function businessDashboard(tenant, query) {
  const business = tenant.business;
  const timezone = business.timezone || 'UTC';
  const range = resolveRange(query);
  const base = { businessId: oid(business._id), ...tenant.branchFilter() };
  if (query.branchId) base.branchId = oid(query.branchId);
  const inRange = { ...base, createdAt: { $gte: range.from, $lte: range.to } };
  const inPrevious = { ...base, createdAt: { $gte: range.previous.from, $lt: range.previous.to } };
  const settings = resolveSettings(business);

  const [current, previous, trendRows, topProducts, branchRows, recentOrders, statusRows, newCustomers, lowStock, tasks, activity] = await Promise.all([
    summarise(inRange),
    summarise(inPrevious),
    Order.aggregate([
      { $match: inRange },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone } },
          orders: { $sum: 1 },
          revenue: { $sum: { $cond: [{ $in: ['$status', REVENUE_EXCLUDED] }, 0, '$pricing.total'] } }
        }
      }
    ]),
    Order.aggregate([
      { $match: { ...inRange, status: { $nin: REVENUE_EXCLUDED } } },
      { $unwind: '$items' },
      { $group: { _id: { $ifNull: ['$items.productId', '$items.name'] }, name: { $last: '$items.name' }, quantity: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' } } },
      { $sort: { revenue: -1 } },
      { $limit: 5 }
    ]),
    Order.aggregate([
      { $match: inRange },
      { $group: { _id: '$branchId', orders: { $sum: 1 }, revenue: { $sum: { $cond: [{ $in: ['$status', REVENUE_EXCLUDED] }, 0, '$pricing.total'] } } } },
      { $lookup: { from: 'branches', localField: '_id', foreignField: '_id', as: 'branch', pipeline: [{ $project: { name: 1 } }] } },
      { $project: { orders: 1, revenue: 1, name: { $ifNull: [{ $first: '$branch.name' }, 'Unassigned'] } } },
      { $sort: { revenue: -1 } }
    ]),
    Order.find(base).sort({ createdAt: -1 }).limit(6).select('orderNumber customer.name status pricing.total pricing.currency createdAt payment.status').lean(),
    Order.aggregate([{ $match: inRange }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    CustomerProfile.aggregate([
      { $match: { businessId: oid(business._id), firstOrderAt: { $gte: range.from, $lte: range.to } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$firstOrderAt', timezone } }, count: { $sum: 1 } } }
    ]),
    tenant.modules.includes('inventory') && tenant.can('inventory.read')
      ? InventoryLevel.aggregate([
          { $match: { businessId: oid(business._id), ...tenant.branchFilter() } },
          { $addFields: { available: { $subtract: ['$onHand', '$reserved'] }, threshold: { $ifNull: ['$lowStockThreshold', settings.inventory.defaultLowStockThreshold] } } },
          { $match: { $expr: { $lte: ['$available', '$threshold'] } } },
          { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'product', pipeline: [{ $match: { deletedAt: null, trackInventory: true } }, { $project: { name: 1 } }] } },
          { $unwind: '$product' },
          { $lookup: { from: 'branches', localField: 'branchId', foreignField: '_id', as: 'branch', pipeline: [{ $project: { name: 1 } }] } },
          { $project: { available: 1, threshold: 1, productId: 1, name: '$product.name', branch: { $first: '$branch.name' } } },
          { $sort: { available: 1 } },
          { $limit: 8 }
        ])
      : [],
    Promise.all([
      Order.countDocuments({ ...base, status: 'pending' }),
      Order.countDocuments({ ...base, status: 'ready' }),
      Order.countDocuments({ ...base, 'fulfillment.type': 'delivery', 'fulfillment.assignedTo': null, status: { $in: ['confirmed', 'preparing', 'ready', 'processing'] } }),
      Review.countDocuments({ businessId: business._id, type: 'report', 'response.text': '' }),
      Payment.countDocuments({ businessId: business._id, status: 'pending' })
    ]),
    tenant.can('audit.read')
      ? AuditLog.find({ businessId: business._id }).sort({ createdAt: -1 }).limit(8).select('action actorName resourceType createdAt').lean()
      : []
  ]);

  const keys = dayKeys(range.from, range.to, timezone);
  const trendMap = new Map(trendRows.map((row) => [row._id, row]));
  const growthMap = new Map(newCustomers.map((row) => [row._id, row.count]));

  return {
    range: { from: range.from, to: range.to, timezone },
    currency: business.currency,
    kpis: {
      ...current,
      changes: {
        revenue: change(current.revenue, previous.revenue),
        orders: change(current.orders, previous.orders),
        customers: change(current.customers, previous.customers),
        averageOrderValue: change(current.averageOrderValue, previous.averageOrderValue)
      },
      newCustomers: newCustomers.reduce((sum, row) => sum + row.count, 0)
    },
    trend: keys.map((key) => ({ date: key, revenue: roundMoney(trendMap.get(key)?.revenue || 0), orders: trendMap.get(key)?.orders || 0, newCustomers: growthMap.get(key) || 0 })),
    statusBreakdown: Object.fromEntries(statusRows.map((row) => [row._id, row.count])),
    topProducts: topProducts.map((row) => ({ productId: row._id, name: row.name, quantity: row.quantity, revenue: roundMoney(row.revenue) })),
    branches: branchRows.map((row) => ({ branchId: row._id, name: row.name, orders: row.orders, revenue: roundMoney(row.revenue) })),
    recentOrders,
    inventoryAlerts: lowStock,
    tasks: { pendingOrders: tasks[0], readyOrders: tasks[1], unassignedDeliveries: tasks[2], openReports: tasks[3], pendingPayments: tasks[4] },
    activity
  };
}

/** Platform-wide dashboard for super admins. */
async function platformDashboard(query) {
  const range = resolveRange(query);
  const inRange = { createdAt: { $gte: range.from, $lte: range.to } };
  const [current, previous, businessCounts, users, newBusinesses, topBusinesses, trendRows] = await Promise.all([
    summarise(inRange),
    summarise({ createdAt: { $gte: range.previous.from, $lt: range.previous.to } }),
    Business.aggregate([{ $match: { deletedAt: null } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.countDocuments({}),
    Business.countDocuments({ ...inRange, deletedAt: null }),
    Order.aggregate([
      { $match: { ...inRange, status: { $nin: REVENUE_EXCLUDED } } },
      { $group: { _id: '$businessId', revenue: { $sum: '$pricing.total' }, orders: { $sum: 1 }, currency: { $first: '$pricing.currency' } } },
      { $sort: { orders: -1 } },
      { $limit: 8 },
      { $lookup: { from: 'businesses', localField: '_id', foreignField: '_id', as: 'business', pipeline: [{ $project: { name: 1, type: 1, status: 1 } }] } },
      { $project: { revenue: 1, orders: 1, currency: 1, business: { $first: '$business' } } }
    ]),
    Order.aggregate([
      { $match: inRange },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, orders: { $sum: 1 } } }
    ])
  ]);
  const keys = dayKeys(range.from, range.to, 'UTC');
  const trendMap = new Map(trendRows.map((row) => [row._id, row.orders]));
  const counts = Object.fromEntries(businessCounts.map((row) => [row._id, row.count]));
  return {
    range: { from: range.from, to: range.to, timezone: 'UTC' },
    kpis: {
      orders: current.orders,
      ordersChange: change(current.orders, previous.orders),
      customers: current.customers,
      activeBusinesses: counts.active || 0,
      pendingBusinesses: counts.pending || 0,
      suspendedBusinesses: counts.suspended || 0,
      newBusinesses,
      users
    },
    // Revenue is reported per business because businesses may use different currencies.
    topBusinesses: topBusinesses.map((row) => ({ ...row, revenue: roundMoney(row.revenue) })),
    trend: keys.map((key) => ({ date: key, orders: trendMap.get(key) || 0 }))
  };
}

module.exports = { businessDashboard, platformDashboard, resolveRange };
