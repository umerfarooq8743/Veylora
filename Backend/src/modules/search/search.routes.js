const express = require('express');
const { Product, Order, CustomerProfile, Branch, Membership, Business, User } = require('../../models');
const { ok } = require('../../core/http/response');
const { validate, z, escapeRegex } = require('../../core/validation');
const { visibilityFilter } = require('../orders/order.service');

const query = z.object({ q: z.string().trim().min(1).max(80) });
const LIMIT = 5;

/** GET /api/businesses/:businessId/search — results limited to what the member may see. */
const businessSearch = express.Router({ mergeParams: true });
businessSearch.get('/', validate({ query }), async (req, res) => {
  const { tenant } = req;
  const pattern = new RegExp(escapeRegex(req.valid.query.q), 'i');
  const base = `/app/${tenant.businessId}`;
  const tasks = [];

  if (tenant.can('products.read')) {
    tasks.push(
      Product.find({ businessId: tenant.businessId, deletedAt: null, $or: [{ name: pattern }, { sku: pattern }] }).limit(LIMIT).select('name status price').lean()
        .then((rows) => rows.map((row) => ({ type: 'product', id: row._id, title: row.name, subtitle: `${row.status} · ${row.price}`, link: `${base}/products/${row._id}` })))
    );
  }
  if (tenant.can('orders.read') || tenant.can('delivery.read')) {
    tasks.push(
      Order.find({ ...visibilityFilter(tenant, req.user._id), $or: [{ orderNumber: pattern }, { 'customer.name': pattern }, { 'customer.phone': pattern }] })
        .sort({ createdAt: -1 }).limit(LIMIT).select('orderNumber customer.name status').lean()
        .then((rows) => rows.map((row) => ({ type: 'order', id: row._id, title: row.orderNumber, subtitle: `${row.customer?.name} · ${row.status}`, link: `${base}/orders/${row._id}` })))
    );
  }
  if (tenant.can('customers.read') && tenant.modules.includes('customers')) {
    tasks.push(
      CustomerProfile.find({ businessId: tenant.businessId, $or: [{ name: pattern }, { email: pattern }, { phone: pattern }] }).limit(LIMIT).select('customerId name email').lean()
        .then((rows) => rows.map((row) => ({ type: 'customer', id: row.customerId, title: row.name, subtitle: row.email, link: `${base}/customers/${row.customerId}` })))
    );
  }
  if (tenant.can('business.read')) {
    tasks.push(
      Branch.find({ businessId: tenant.businessId, $or: [{ name: pattern }, { code: pattern }], ...(tenant.branchScope ? { _id: { $in: tenant.branchScope } } : {}) }).limit(LIMIT).select('name code').lean()
        .then((rows) => rows.map((row) => ({ type: 'branch', id: row._id, title: row.name, subtitle: row.code, link: `${base}/branches` })))
    );
  }
  if (tenant.can('team.read') || tenant.can('team.manage')) {
    tasks.push(
      Membership.find({ businessId: tenant.businessId, userId: { $ne: null } }).populate({ path: 'userId', select: 'name email', match: { $or: [{ name: pattern }, { email: pattern }] } }).limit(200).lean()
        .then((rows) => rows.filter((row) => row.userId).slice(0, LIMIT).map((row) => ({ type: 'employee', id: row.userId._id, title: row.userId.name, subtitle: row.role, link: `${base}/team` })))
    );
  }
  const groups = await Promise.all(tasks);
  return ok(res, groups.flat());
});

/** GET /api/platform/search — super admin only (mounted behind requirePlatformAdmin). */
const platformSearch = express.Router();
platformSearch.get('/', validate({ query }), async (req, res) => {
  const pattern = new RegExp(escapeRegex(req.valid.query.q), 'i');
  const [businesses, users] = await Promise.all([
    Business.find({ deletedAt: null, $or: [{ name: pattern }, { slug: pattern }] }).limit(LIMIT).select('name type status').lean(),
    User.find({ $or: [{ name: pattern }, { email: pattern }] }).limit(LIMIT).select('name email').lean()
  ]);
  return ok(res, [
    ...businesses.map((row) => ({ type: 'business', id: row._id, title: row.name, subtitle: `${row.type} · ${row.status}`, link: `/platform/businesses?focus=${row._id}` })),
    ...users.map((row) => ({ type: 'user', id: row._id, title: row.name, subtitle: row.email, link: `/platform/users?focus=${row._id}` }))
  ]);
});

module.exports = { businessSearch, platformSearch };
