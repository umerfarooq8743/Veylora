const { Notification, Membership, Order, Business, Product, User } = require('../../models');
const { SYSTEM_ROLES } = require('../../core/permissions/catalogue');
const { resolvePermissions } = require('../../core/middleware/tenant');
const { resolveSettings } = require('../../core/settings/registry');
const { getWorkflow } = require('../../core/config/businessTypes');
const { sendEmail } = require('../../integrations/email');
const { config } = require('../../config/env');
const bus = require('../../core/events/bus');
const realtime = require('../realtime/realtime');

/** Inserts notifications; the unique (userId, dedupeKey) index silently drops duplicates. */
async function notify(recipients, notification) {
  const unique = [...new Set(recipients.map(String))];
  if (!unique.length) return 0;
  try {
    const result = await Notification.insertMany(
      unique.map((userId) => ({ ...notification, userId })),
      { ordered: false }
    );
    pushLive(result);
    return result.length;
  } catch (error) {
    if (error?.code === 11000 || error?.writeErrors) {
      pushLive(error.insertedDocs || []);
      return error.insertedDocs?.length || 0;
    }
    throw error;
  }
}

/** Streams freshly stored notifications to the recipients' open sessions. */
function pushLive(documents) {
  for (const document of documents) {
    const plain = typeof document.toObject === 'function' ? document.toObject() : document;
    realtime.publish(plain.userId, 'notification', plain);
  }
}

/** Tells staff who can see an order that it changed, so live boards refresh instantly. */
async function broadcastOrder(order, change) {
  const [readers, riders] = await Promise.all([
    membersWithPermission(order.businessId, 'orders.read', order.branchId),
    order.fulfillment?.assignedTo ? Promise.resolve([order.fulfillment.assignedTo]) : Promise.resolve([])
  ]);
  const payload = { orderId: order._id, businessId: order.businessId, orderNumber: order.orderNumber, status: order.status, change };
  for (const userId of new Set([...readers, ...riders].map(String))) realtime.publish(userId, 'order.updated', payload);
}

/** Active members of a business holding a permission, optionally limited to a branch. */
async function membersWithPermission(businessId, permission, branchId = null) {
  const memberships = await Membership.find({ businessId, status: 'active', userId: { $ne: null } }).lean();
  const result = [];
  for (const membership of memberships) {
    if (branchId && membership.branchIds?.length && !membership.branchIds.some((id) => String(id) === String(branchId))) continue;
    const permissions = membership.role === 'custom' ? await resolvePermissions(membership) : SYSTEM_ROLES[membership.role]?.permissions || [];
    if (permissions.includes(permission)) result.push(membership.userId);
  }
  return result;
}

function registerHandlers() {
  bus.on('order.placed', async ({ orderId, businessId }) => {
    const [order, business] = await Promise.all([Order.findById(orderId).lean(), Business.findById(businessId)]);
    if (!order || !business) return;
    await broadcastOrder(order, 'placed');
    const settings = resolveSettings(business).notifications;
    if (!settings.notifyStaffOnNewOrder) return;
    const recipients = await membersWithPermission(businessId, 'orders.read', order.branchId);
    await notify(recipients, {
      businessId,
      type: 'order',
      title: `New order ${order.orderNumber}`,
      body: `${order.customer.name} · ${order.items.length} item(s) · ${order.pricing.currency} ${order.pricing.total}`,
      link: `/app/${businessId}/orders/${order._id}`,
      dedupeKey: `order.placed:${order._id}`
    });
    if (settings.emailStaffOnNewOrder) {
      const users = await User.find({ _id: { $in: recipients } }).select('email').lean();
      await Promise.all(
        users.map((user) =>
          sendEmail({ to: user.email, subject: `New order ${order.orderNumber}`, text: `A new order was placed.\n${config.appUrl}/app/${businessId}/orders/${order._id}` })
        )
      );
    }
  });

  bus.on('order.status_changed', async ({ orderId, businessId, to }) => {
    const [order, business] = await Promise.all([Order.findById(orderId).lean(), Business.findById(businessId)]);
    if (!order || !business) return;
    await broadcastOrder(order, 'status');
    realtime.publish(order.customerId, 'order.updated', { orderId: order._id, status: order.status, orderNumber: order.orderNumber });
    if (!resolveSettings(business).notifications.notifyCustomerOnStatusChange) return;
    const customer = await User.findById(order.customerId).select('preferences').lean();
    if (customer?.preferences?.notifications?.orderUpdates === false) return;
    const label = getWorkflow(business).statuses.find((status) => status.key === to)?.label || to;
    await notify([order.customerId], {
      businessId,
      type: 'order',
      title: `Order ${order.orderNumber}: ${label}`,
      body: `${business.name} updated your order.`,
      link: `/orders/${order._id}`,
      dedupeKey: `order.status:${order._id}:${to}`
    });
  });

  bus.on('order.assigned', async ({ orderId, businessId, userId }) => {
    const order = await Order.findById(orderId).lean();
    if (!order) return;
    await notify([userId], {
      businessId,
      type: 'order',
      title: `Delivery assigned: ${order.orderNumber}`,
      body: `${order.fulfillment.address?.line1 || ''}`.slice(0, 200),
      link: `/app/${businessId}/deliveries`,
      dedupeKey: `order.assigned:${order._id}:${userId}:${order.fulfillment.assignedAt?.getTime?.() || ''}`
    });
  });

  bus.on('inventory.low', async ({ businessId, levelId, productId, branchId, available }) => {
    const business = await Business.findById(businessId);
    if (!business || !resolveSettings(business).notifications.notifyLowStock) return;
    const product = await Product.findById(productId).select('name').lean();
    const recipients = await membersWithPermission(businessId, 'inventory.adjust', branchId);
    await notify(recipients, {
      businessId,
      type: 'inventory',
      title: available <= 0 ? `Out of stock: ${product?.name}` : `Low stock: ${product?.name}`,
      body: `${Math.max(0, available)} unit(s) available.`,
      link: `/app/${businessId}/inventory`,
      dedupeKey: `inventory.low:${levelId}:${new Date().toISOString().slice(0, 13)}`
    });
  });

  bus.on('team.invited', async ({ userId, businessId, businessName, membershipId }) => {
    await notify([userId], {
      businessId,
      type: 'team',
      title: `Invitation to join ${businessName}`,
      body: 'Open the invitation link sent to you to accept.',
      link: '',
      dedupeKey: `team.invited:${membershipId}`
    });
  });

  bus.on('review.created', async ({ reviewId, businessId, report }) => {
    const recipients = await membersWithPermission(businessId, 'reviews.read');
    await notify(recipients, {
      businessId,
      type: 'review',
      title: report ? 'New customer report' : 'New product review',
      body: report ? 'A customer submitted a report.' : 'A customer reviewed one of your products.',
      link: `/app/${businessId}/reviews`,
      dedupeKey: `review.created:${reviewId}`
    });
  });
}

async function listForUser(userId, { page, limit, unread }) {
  const filter = { userId };
  if (unread) filter.readAt = null;
  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, readAt: null })
  ]);
  return { items, meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), unreadCount } };
}

async function markRead(userId, ids) {
  const filter = { userId, readAt: null };
  if (ids?.length) filter._id = { $in: ids };
  const result = await Notification.updateMany(filter, { readAt: new Date() });
  return result.modifiedCount;
}

module.exports = { registerHandlers, notify, membersWithPermission, listForUser, markRead };
