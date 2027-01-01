const mongoose = require('mongoose');
const { Order, Payment, Product, Membership, AuditLog, Business, Branch } = require('../../models');
const { errors } = require('../../core/http/errors');
const { getWorkflow, canTransition } = require('../../core/config/businessTypes');
const { resolveSettings } = require('../../core/settings/registry');
const { escapeRegex } = require('../../core/validation');
const { parseSort } = require('../../core/utils/pagination');
const { SYSTEM_ROLES } = require('../../core/permissions/catalogue');
const { resolvePermissions } = require('../../core/middleware/tenant');
const { FULFILLMENT_TYPE, INVENTORY_STATE, MEMBER_STATUS, ORDER_STATUS, BRANCH_STATUS, isTerminalStatus } = require('../../core/constants/enums');
const inventory = require('../inventory/inventory.service');
const payments = require('../payments/payment.service');
const customers = require('../customers/customer.service');
const audit = require('../audit/audit.service');
const bus = require('../../core/events/bus');

/** Delivery staff without orders.read only ever see orders assigned to them. */
function visibilityFilter(tenant, userId) {
  const filter = { businessId: tenant.businessId, ...tenant.branchFilter() };
  if (!tenant.can('orders.read')) filter['fulfillment.assignedTo'] = userId;
  return filter;
}

async function list(tenant, userId, query) {
  const { page, limit, q, sort, status, branchId, from, to, paymentStatus, fulfillmentType, assignedTo, customerId } = query;
  const filter = visibilityFilter(tenant, userId);
  if (status) filter.status = { $in: status.split(',').slice(0, 10) };
  if (branchId) {
    if (!tenant.canAccessBranch(branchId)) throw errors.notFound('Branch');
    filter.branchId = branchId;
  }
  if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (paymentStatus) filter['payment.status'] = paymentStatus;
  if (fulfillmentType) filter['fulfillment.type'] = fulfillmentType;
  if (assignedTo) filter['fulfillment.assignedTo'] = assignedTo === 'me' ? userId : assignedTo;
  if (customerId) filter.customerId = customerId;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ orderNumber: pattern }, { 'customer.name': pattern }, { 'customer.phone': pattern }, { 'customer.email': pattern }];
  }

  const [items, total] = await Promise.all([
    Order.find(filter)
      .sort(parseSort(sort, ['createdAt', 'pricing.total', 'status', 'sequence']))
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-statusHistory -internalNotes')
      .populate('branchId', 'name code')
      .populate('fulfillment.assignedTo', 'name')
      .lean(),
    Order.countDocuments(filter)
  ]);
  return { items, meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

async function load(tenant, userId, orderId) {
  if (!mongoose.isValidObjectId(orderId)) throw errors.notFound('Order');
  const order = await Order.findOne({ _id: orderId, ...visibilityFilter(tenant, userId) });
  if (!order) throw errors.notFound('Order');
  return order;
}

async function get(tenant, userId, orderId) {
  const order = await load(tenant, userId, orderId);
  await order.populate([
    { path: 'branchId', select: 'name code phone address' },
    { path: 'fulfillment.assignedTo', select: 'name phone' },
    { path: 'statusHistory.by', select: 'name' }
  ]);
  const [payment, activity] = await Promise.all([
    tenant.can('payments.read') ? Payment.findOne({ orderId: order._id, businessId: tenant.businessId }).lean() : null,
    AuditLog.find({ businessId: tenant.businessId, resourceType: 'order', resourceId: String(order._id) })
      .sort({ createdAt: 1 })
      .select('action actorName createdAt metadata after')
      .lean()
  ]);
  const workflow = getWorkflow(tenant.business);
  return {
    ...order.toObject(),
    payment: payment || order.payment,
    activity,
    allowedTransitions: allowedTransitions(tenant, userId, order, workflow)
  };
}

function allowedTransitions(tenant, userId, order, workflow) {
  const next = (workflow.transitions[order.status] || []).filter(
    (status) => !(workflow.deliveryOnly.includes(status) && order.fulfillment.type !== FULFILLMENT_TYPE.DELIVERY)
  );
  return next.filter((status) => {
    if (status === ORDER_STATUS.CANCELLED) return tenant.can('orders.cancel');
    if (tenant.can('orders.update_status')) return true;
    const assigned = order.fulfillment.assignedTo && String(order.fulfillment.assignedTo._id || order.fulfillment.assignedTo) === String(userId);
    return tenant.can('delivery.update') && assigned && [ORDER_STATUS.OUT_FOR_DELIVERY, ORDER_STATUS.COMPLETED].includes(status);
  });
}

/**
 * Moves an order through the business workflow, applying inventory, payment, loyalty,
 * stats, audit and notification side effects. `actor` is null for system transitions.
 */
async function transition(tenant, actor, orderId, { status, note = '', reason = '' }) {
  const business = tenant.business;
  const order = tenant.isSystem
    ? await Order.findOne({ _id: orderId, businessId: business._id })
    : await load(tenant, actor._id, orderId);
  if (!order) throw errors.notFound('Order');

  const workflow = getWorkflow(business);
  if (!canTransition(workflow, order.status, status)) {
    throw errors.conflict(`An order cannot move from ${order.status} to ${status}.`, 'INVALID_TRANSITION');
  }
  if (workflow.deliveryOnly.includes(status) && order.fulfillment.type !== FULFILLMENT_TYPE.DELIVERY) {
    throw errors.conflict('This status only applies to delivery orders.', 'INVALID_TRANSITION');
  }
  if (!tenant.isSystem && !allowedTransitions(tenant, actor._id, order, workflow).includes(status)) {
    throw errors.forbidden('Your role does not allow this status change.', 'PERMISSION_DENIED');
  }

  const previous = order.status;
  const actorId = actor?._id || null;
  const settings = resolveSettings(business);

  // Conditional update guards against two staff members changing the same order concurrently.
  const now = new Date();
  const set = { status };
  if (status === ORDER_STATUS.COMPLETED) {
    set.completedAt = now;
    if (order.fulfillment.type === FULFILLMENT_TYPE.DELIVERY) set['fulfillment.deliveredAt'] = now;
  }
  if (status === ORDER_STATUS.CANCELLED) {
    set.cancelledAt = now;
    set.cancelReason = reason || note;
  }
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: previous },
    { $set: set, $push: { statusHistory: { status, at: now, by: actorId, note: note || reason } } },
    { returnDocument: 'after' }
  );
  if (!updated) throw errors.conflict('This order was updated by someone else. Refresh and try again.', 'STALE_ORDER');

  // Inventory side effects
  if (updated.inventoryState === INVENTORY_STATE.RESERVED && workflow.commitStockAt.includes(status)) {
    await inventory.commitForOrder(business, updated, actorId);
    updated.inventoryState = INVENTORY_STATE.COMMITTED;
  } else if (status === ORDER_STATUS.CANCELLED && updated.inventoryState === INVENTORY_STATE.RESERVED) {
    await inventory.releaseForOrder(business, updated, actorId);
    updated.inventoryState = INVENTORY_STATE.RELEASED;
  } else if (status === ORDER_STATUS.CANCELLED && updated.inventoryState === INVENTORY_STATE.COMMITTED && settings.inventory.restockOnCancel) {
    await inventory.restoreForOrder(business, updated, actorId);
    updated.inventoryState = INVENTORY_STATE.RESTORED;
  }
  if (status === ORDER_STATUS.COMPLETED && updated.inventoryState === INVENTORY_STATE.RESERVED) {
    await inventory.commitForOrder(business, updated, actorId);
    updated.inventoryState = INVENTORY_STATE.COMMITTED;
  }
  await Order.updateOne({ _id: updated._id }, { inventoryState: updated.inventoryState });

  if (isTerminalStatus(status)) await payments.settleForOrder(updated, status, actorId);

  if (status === ORDER_STATUS.CANCELLED) {
    await customers.recordOrderCancelled(updated);
    if (updated.coupon?.couponId) {
      const { releaseCoupon } = require('./checkout.service');
      await releaseCoupon(updated.coupon.couponId, updated._id);
    }
  }

  if (status === ORDER_STATUS.COMPLETED) {
    await Promise.all(
      updated.items.filter((item) => item.productId).map((item) => Product.updateOne({ _id: item.productId }, { $inc: { soldCount: item.quantity } }))
    );
    await customers.awardLoyalty(business, updated);
  }

  await audit.record(
    { actorId, actorName: actor?.name || 'System', actorEmail: actor?.email || '', businessId: business._id },
    { action: status === ORDER_STATUS.CANCELLED ? 'order.cancelled' : 'order.status_changed', resourceType: 'order', resourceId: updated._id, branchId: updated.branchId, before: { status: previous }, after: { status }, metadata: { note: note || reason } }
  );
  bus.emit('order.status_changed', { orderId: updated._id, businessId: business._id, from: previous, to: status });
  return Order.findById(updated._id).lean();
}

/** Whether the customer may cancel online: the business allows it and the workflow permits it. */
function canCustomerCancel(business, order) {
  return resolveSettings(business).orders.customerCancellableStatuses.includes(order.status) && canTransition(getWorkflow(business), order.status, ORDER_STATUS.CANCELLED);
}

async function customerCancel(user, orderId, reason, meta) {
  if (!mongoose.isValidObjectId(orderId)) throw errors.notFound('Order');
  const order = await Order.findOne({ _id: orderId, customerId: user._id });
  if (!order) throw errors.notFound('Order');
  const business = await Business.findById(order.businessId);
  if (!canCustomerCancel(business, order)) {
    throw errors.conflict('This order can no longer be cancelled online. Please contact the business.', 'CANCEL_NOT_ALLOWED');
  }
  const result = await transition({ business, isSystem: true }, user, order._id, { status: ORDER_STATUS.CANCELLED, reason: reason || 'Cancelled by customer' });
  await audit.record({ actorId: user._id, actorName: user.name, businessId: business._id, ...meta }, { action: 'order.cancelled_by_customer', resourceType: 'order', resourceId: order._id });
  return result;
}

async function canReceiveDeliveries(businessId, userId) {
  const membership = await Membership.findOne({ businessId, userId, status: MEMBER_STATUS.ACTIVE }).lean();
  if (!membership) return false;
  const permissions = membership.role === 'custom' ? await resolvePermissions(membership) : SYSTEM_ROLES[membership.role]?.permissions || [];
  return permissions.includes('delivery.update');
}

async function edit(tenant, actor, orderId, input, ctx) {
  const order = await load(tenant, actor._id, orderId);
  const before = { internalNotes: order.internalNotes, branchId: order.branchId, assignedTo: order.fulfillment.assignedTo, estimatedReadyAt: order.fulfillment.estimatedReadyAt };
  const terminal = isTerminalStatus(order.status);

  if (input.internalNotes !== undefined) order.internalNotes = input.internalNotes;
  if (input.estimatedReadyAt !== undefined) order.fulfillment.estimatedReadyAt = input.estimatedReadyAt;

  if (input.branchId && String(input.branchId) !== String(order.branchId)) {
    if (terminal || order.inventoryState !== INVENTORY_STATE.NONE) {
      throw errors.conflict('Branch can only change for open orders without stock reservations.', 'BRANCH_LOCKED');
    }
    if (!tenant.canAccessBranch(input.branchId)) throw errors.notFound('Branch');
    if (!(await Branch.exists({ _id: input.branchId, businessId: tenant.businessId, status: BRANCH_STATUS.ACTIVE }))) throw errors.badRequest('Branch not found.');
    order.branchId = input.branchId;
  }

  if (input.assignedTo !== undefined) {
    if (!tenant.can('delivery.manage') && !tenant.can('orders.edit')) throw errors.forbidden('You cannot assign deliveries.');
    if (order.fulfillment.type !== FULFILLMENT_TYPE.DELIVERY) throw errors.badRequest('Only delivery orders can be assigned.');
    if (terminal) throw errors.conflict('Completed or cancelled orders cannot be reassigned.');
    if (input.assignedTo && !(await canReceiveDeliveries(tenant.businessId, input.assignedTo))) {
      throw errors.badRequest('The selected person cannot receive deliveries in this business.');
    }
    order.fulfillment.assignedTo = input.assignedTo || null;
    order.fulfillment.assignedAt = input.assignedTo ? new Date() : null;
  }
  await order.save();

  const after = { internalNotes: order.internalNotes, branchId: order.branchId, assignedTo: order.fulfillment.assignedTo, estimatedReadyAt: order.fulfillment.estimatedReadyAt };
  const change = audit.diff(before, after, Object.keys(after));
  if (change.changed.length) {
    await audit.record(ctx, { action: 'order.updated', resourceType: 'order', resourceId: order._id, branchId: order.branchId, before: change.before, after: change.after });
  }
  if (change.changed.includes('assignedTo') && order.fulfillment.assignedTo) {
    bus.emit('order.assigned', { orderId: order._id, businessId: tenant.businessId, userId: order.fulfillment.assignedTo });
  }
  return get(tenant, actor._id, order._id);
}

async function invoice(tenant, userId, orderId) {
  const order = await load(tenant, userId, orderId);
  await order.populate('branchId', 'name address phone');
  const settings = resolveSettings(tenant.business);
  const business = tenant.business;
  return {
    invoiceNumber: `${settings.financial.invoicePrefix}-${String(order.sequence).padStart(5, '0')}`,
    issuedAt: order.createdAt,
    business: {
      name: business.name,
      logoUrl: business.logoUrl,
      address: business.address,
      contact: business.contact,
      taxLabel: business.tax.label,
      taxRegistration: business.tax.registrationNumber
    },
    branch: order.branchId,
    order: order.toObject(),
    footer: settings.financial.invoiceFooter
  };
}

/** Delivery staff can list the people they can assign; used by the assignment picker. */
async function deliveryStaff(tenant) {
  const memberships = await Membership.find({ businessId: tenant.businessId, status: MEMBER_STATUS.ACTIVE, userId: { $ne: null } }).populate('userId', 'name phone').lean();
  const result = [];
  for (const membership of memberships) {
    const permissions = membership.role === 'custom' ? await resolvePermissions(membership) : SYSTEM_ROLES[membership.role]?.permissions || [];
    if (permissions.includes('delivery.update') && membership.userId) {
      result.push({ _id: membership.userId._id, name: membership.userId.name, phone: membership.userId.phone, role: membership.role });
    }
  }
  return result;
}

module.exports = { list, get, transition, customerCancel, canCustomerCancel, edit, invoice, deliveryStaff, visibilityFilter, allowedTransitions };
