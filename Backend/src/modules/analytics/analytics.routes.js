const express = require('express');
const mongoose = require('mongoose');
const { Order, InventoryLevel, Payment, AuditLog, CouponRedemption, CustomerProfile } = require('../../models');
const { ok } = require('../../core/http/response');
const { validate, z, objectId } = require('../../core/validation');
const { requirePermission, requireModule } = require('../../core/middleware/tenant');
const { toCsv } = require('../../core/utils/csv');
const { roundMoney } = require('../../core/utils/money');
const { resolveSettings } = require('../../core/settings/registry');
const audit = require('../audit/audit.service');
const analytics = require('./analytics.service');

const oid = (value) => new mongoose.Types.ObjectId(String(value));
const rangeQuery = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional(), branchId: objectId.optional() });

const dashboard = express.Router({ mergeParams: true });
dashboard.use(requireModule('analytics'));
dashboard.get('/dashboard', requirePermission('analytics.read'), validate({ query: rangeQuery }), async (req, res) => {
  if (req.valid.query.branchId && !req.tenant.canAccessBranch(req.valid.query.branchId)) req.valid.query.branchId = undefined;
  return ok(res, await analytics.businessDashboard(req.tenant, req.valid.query));
});

/**
 * Report definitions: each returns { columns, rows } computed with aggregation pipelines
 * (bounded by date range and hard row caps), never by loading whole collections.
 */
const REPORTS = {
  sales: {
    label: 'Sales by day',
    async build(tenant, { from, to, branchId }) {
      const match = { businessId: oid(tenant.businessId), createdAt: { $gte: from, $lte: to }, ...tenant.branchFilter() };
      if (branchId) match.branchId = oid(branchId);
      const rows = await Order.aggregate([
        { $match: match },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: tenant.business.timezone } },
            orders: { $sum: 1 },
            cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
            gross: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 0, '$pricing.subtotal'] } },
            discounts: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 0, '$pricing.discountTotal'] } },
            tax: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 0, '$pricing.taxTotal'] } },
            delivery: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 0, '$pricing.deliveryFee'] } },
            revenue: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 0, '$pricing.total'] } }
          }
        },
        { $sort: { _id: 1 } }
      ]);
      return {
        columns: [
          { key: 'date', label: 'Date' }, { key: 'orders', label: 'Orders' }, { key: 'cancelled', label: 'Cancelled' },
          { key: 'gross', label: 'Gross sales', money: true }, { key: 'discounts', label: 'Discounts', money: true },
          { key: 'tax', label: 'Tax', money: true }, { key: 'delivery', label: 'Delivery fees', money: true }, { key: 'revenue', label: 'Revenue', money: true }
        ],
        rows: rows.map((row) => ({ date: row._id, orders: row.orders, cancelled: row.cancelled, gross: roundMoney(row.gross), discounts: roundMoney(row.discounts), tax: roundMoney(row.tax), delivery: roundMoney(row.delivery), revenue: roundMoney(row.revenue) }))
      };
    }
  },
  products: {
    label: 'Product performance',
    async build(tenant, { from, to, branchId }) {
      const match = { businessId: oid(tenant.businessId), createdAt: { $gte: from, $lte: to }, status: { $ne: 'cancelled' }, ...tenant.branchFilter() };
      if (branchId) match.branchId = oid(branchId);
      const rows = await Order.aggregate([
        { $match: match },
        { $unwind: '$items' },
        { $group: { _id: { $ifNull: ['$items.productId', '$items.name'] }, name: { $last: '$items.name' }, quantity: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' }, orders: { $addToSet: '$_id' } } },
        { $project: { name: 1, quantity: 1, revenue: 1, orders: { $size: '$orders' } } },
        { $sort: { revenue: -1 } },
        { $limit: 1000 }
      ]);
      return {
        columns: [{ key: 'name', label: 'Product' }, { key: 'quantity', label: 'Units sold' }, { key: 'orders', label: 'Orders' }, { key: 'revenue', label: 'Revenue', money: true }],
        rows: rows.map((row) => ({ name: row.name, quantity: row.quantity, orders: row.orders, revenue: roundMoney(row.revenue) }))
      };
    }
  },
  inventory: {
    label: 'Inventory levels',
    module: 'inventory',
    permission: 'inventory.read',
    async build(tenant, { branchId }) {
      const threshold = resolveSettings(tenant.business).inventory.defaultLowStockThreshold;
      const match = { businessId: oid(tenant.businessId), ...tenant.branchFilter() };
      if (branchId) match.branchId = oid(branchId);
      const rows = await InventoryLevel.aggregate([
        { $match: match },
        { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'product', pipeline: [{ $match: { deletedAt: null } }, { $project: { name: 1, sku: 1 } }] } },
        { $unwind: '$product' },
        { $lookup: { from: 'branches', localField: 'branchId', foreignField: '_id', as: 'branch', pipeline: [{ $project: { name: 1 } }] } },
        { $project: { name: '$product.name', sku: '$product.sku', branch: { $first: '$branch.name' }, onHand: 1, reserved: 1, available: { $subtract: ['$onHand', '$reserved'] }, threshold: { $ifNull: ['$lowStockThreshold', threshold] } } },
        { $sort: { available: 1 } },
        { $limit: 5000 }
      ]);
      return {
        columns: [{ key: 'name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'branch', label: 'Branch' }, { key: 'onHand', label: 'On hand' }, { key: 'reserved', label: 'Reserved' }, { key: 'available', label: 'Available' }, { key: 'threshold', label: 'Low-stock threshold' }],
        rows
      };
    }
  },
  customers: {
    label: 'Customers',
    module: 'customers',
    permission: 'customers.read',
    async build(tenant) {
      const rows = await CustomerProfile.find({ businessId: tenant.businessId }).sort({ totalSpent: -1 }).limit(5000).lean();
      return {
        columns: [{ key: 'name', label: 'Customer' }, { key: 'email', label: 'Email' }, { key: 'orderCount', label: 'Orders' }, { key: 'totalSpent', label: 'Total spent', money: true }, { key: 'averageOrderValue', label: 'Average order', money: true }, { key: 'loyaltyPoints', label: 'Points' }, { key: 'lastOrderAt', label: 'Last order' }],
        rows: rows.map((row) => ({ ...row, averageOrderValue: row.orderCount ? roundMoney(row.totalSpent / row.orderCount) : 0 }))
      };
    }
  },
  payments: {
    label: 'Payments',
    module: 'payments',
    permission: 'payments.read',
    async build(tenant, { from, to }) {
      const rows = await Payment.find({ businessId: tenant.businessId, createdAt: { $gte: from, $lte: to } }).sort({ createdAt: -1 }).limit(10_000).lean();
      return {
        columns: [{ key: 'reference', label: 'Reference' }, { key: 'createdAt', label: 'Date' }, { key: 'method', label: 'Method' }, { key: 'status', label: 'Status' }, { key: 'amount', label: 'Amount', money: true }, { key: 'refundedAmount', label: 'Refunded', money: true }],
        rows
      };
    }
  },
  staff: {
    label: 'Staff activity',
    permission: 'audit.read',
    async build(tenant, { from, to }) {
      const rows = await AuditLog.aggregate([
        { $match: { businessId: oid(tenant.businessId), createdAt: { $gte: from, $lte: to }, actorId: { $ne: null } } },
        { $group: { _id: '$actorId', name: { $last: '$actorName' }, actions: { $sum: 1 }, orderUpdates: { $sum: { $cond: [{ $regexMatch: { input: '$action', regex: /^order\./ } }, 1, 0] } }, catalogChanges: { $sum: { $cond: [{ $regexMatch: { input: '$action', regex: /^product\./ } }, 1, 0] } }, lastActive: { $max: '$createdAt' } } },
        { $sort: { actions: -1 } },
        { $limit: 500 }
      ]);
      return {
        columns: [{ key: 'name', label: 'Person' }, { key: 'actions', label: 'Actions' }, { key: 'orderUpdates', label: 'Order updates' }, { key: 'catalogChanges', label: 'Catalog changes' }, { key: 'lastActive', label: 'Last active' }],
        rows
      };
    }
  },
  promotions: {
    label: 'Coupon performance',
    module: 'promotions',
    permission: 'promotions.manage',
    async build(tenant, { from, to }) {
      const rows = await CouponRedemption.aggregate([
        { $match: { businessId: oid(tenant.businessId), status: 'active', createdAt: { $gte: from, $lte: to } } },
        { $group: { _id: '$couponId', redemptions: { $sum: 1 }, discount: { $sum: '$discount' }, customers: { $addToSet: '$customerId' } } },
        { $lookup: { from: 'coupons', localField: '_id', foreignField: '_id', as: 'coupon', pipeline: [{ $project: { code: 1, type: 1, value: 1 } }] } },
        { $project: { code: { $first: '$coupon.code' }, redemptions: 1, discount: 1, customers: { $size: '$customers' } } },
        { $sort: { redemptions: -1 } }
      ]);
      return {
        columns: [{ key: 'code', label: 'Coupon' }, { key: 'redemptions', label: 'Redemptions' }, { key: 'customers', label: 'Customers' }, { key: 'discount', label: 'Discount given', money: true }],
        rows: rows.map((row) => ({ ...row, discount: roundMoney(row.discount) }))
      };
    }
  }
};

const reports = express.Router({ mergeParams: true });
reports.get('/', requirePermission('reports.read'), (req, res) =>
  ok(
    res,
    Object.entries(REPORTS)
      .filter(([, report]) => (!report.module || req.tenant.modules.includes(report.module)) && (!report.permission || req.tenant.can(report.permission)))
      .map(([key, report]) => ({ key, label: report.label }))
  )
);

reports.get(
  '/:report',
  requirePermission('reports.read'),
  validate({ params: z.object({ report: z.enum(Object.keys(REPORTS)) }), query: rangeQuery.extend({ format: z.enum(['json', 'csv']).default('json') }) }),
  async (req, res) => {
    const report = REPORTS[req.valid.params.report];
    if (report.module && !req.tenant.modules.includes(report.module)) return res.status(403).json({ success: false, error: { code: 'MODULE_DISABLED', message: 'This module is not enabled.' } });
    if (report.permission && !req.tenant.can(report.permission)) return res.status(403).json({ success: false, error: { code: 'PERMISSION_DENIED', message: 'Your role does not allow this report.' } });
    const range = analytics.resolveRange(req.valid.query);
    if (req.valid.query.branchId && !req.tenant.canAccessBranch(req.valid.query.branchId)) req.valid.query.branchId = undefined;
    const result = await report.build(req.tenant, { ...req.valid.query, from: range.from, to: range.to });
    await audit.record(audit.contextFromRequest(req), { action: 'report.generated', resourceType: 'report', resourceId: req.valid.params.report, metadata: { format: req.valid.query.format, rows: result.rows.length } });

    if (req.valid.query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${req.valid.params.report}-report.csv"`);
      return res.send(toCsv(result.columns.map((column) => ({ label: column.label, value: (row) => row[column.key] })), result.rows));
    }
    return ok(res, { key: req.valid.params.report, label: report.label, range, currency: req.tenant.business.currency, ...result });
  }
);

module.exports = { dashboard, reports };
