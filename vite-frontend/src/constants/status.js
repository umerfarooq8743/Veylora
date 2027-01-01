import { BRANCH_STATUS, BUSINESS_STATUS, MEMBER_STATUS, ORDER_STATUS, PAYMENT_EVENT, PAYMENT_METHOD, PAYMENT_STATUS, PRODUCT_STATUS, USER_STATUS } from './enums';

/**
 * How each status is shown. Order statuses normally come from the business workflow (API);
 * DEFAULT_ORDER_STATUS_META is the fallback.
 * @typedef {import('../types/models').StatusMeta} StatusMeta
 */

/** @type {Record<string, StatusMeta>} */
export const PAYMENT_STATUS_META = {
  [PAYMENT_STATUS.PENDING]: { label: 'Pending', tone: 'warning' },
  [PAYMENT_STATUS.PAID]: { label: 'Paid', tone: 'success' },
  [PAYMENT_STATUS.FAILED]: { label: 'Failed', tone: 'danger' },
  [PAYMENT_STATUS.REFUNDED]: { label: 'Refunded', tone: 'info' },
  [PAYMENT_STATUS.PARTIALLY_REFUNDED]: { label: 'Partially refunded', tone: 'info' }
};

/** @type {Record<string, string>} */
export const PAYMENT_METHOD_LABEL = {
  [PAYMENT_METHOD.COD]: 'Cash on delivery',
  [PAYMENT_METHOD.CASH]: 'Cash',
  [PAYMENT_METHOD.CARD]: 'Card'
};

/** Wording for what staff can record on a payment. @type {Record<string, string>} */
export const PAYMENT_ACTION_LABEL = {
  [PAYMENT_EVENT.PAID]: 'Mark as paid',
  [PAYMENT_EVENT.FAILED]: 'Mark as failed',
  [PAYMENT_EVENT.REFUND]: 'Record refund',
  [PAYMENT_EVENT.NOTE]: 'Add note'
};

/** @type {Record<string, StatusMeta>} */
export const PRODUCT_STATUS_META = {
  [PRODUCT_STATUS.DRAFT]: { label: 'Draft' },
  [PRODUCT_STATUS.PUBLISHED]: { label: 'Published', tone: 'success' },
  [PRODUCT_STATUS.ARCHIVED]: { label: 'Archived', tone: 'warning' }
};

/** @type {Record<string, StatusMeta>} */
export const BUSINESS_STATUS_META = {
  [BUSINESS_STATUS.ACTIVE]: { label: 'Active', tone: 'success' },
  [BUSINESS_STATUS.PENDING]: { label: 'Pending approval', tone: 'warning' },
  [BUSINESS_STATUS.SUSPENDED]: { label: 'Suspended', tone: 'danger' }
};

/** @type {Record<string, StatusMeta>} */
export const MEMBER_STATUS_META = {
  [MEMBER_STATUS.ACTIVE]: { label: 'Active', tone: 'success' },
  [MEMBER_STATUS.INVITED]: { label: 'Invited', tone: 'info' },
  [MEMBER_STATUS.DISABLED]: { label: 'Disabled', tone: 'danger' }
};

/** @type {Record<string, StatusMeta>} */
export const USER_STATUS_META = {
  [USER_STATUS.ACTIVE]: { label: 'Active', tone: 'success' },
  [USER_STATUS.DISABLED]: { label: 'Disabled', tone: 'danger' }
};

/** @type {Record<string, StatusMeta>} */
export const BRANCH_STATUS_META = {
  [BRANCH_STATUS.ACTIVE]: { label: 'Active', tone: 'success' },
  [BRANCH_STATUS.INACTIVE]: { label: 'Inactive' }
};

/** @type {Record<string, StatusMeta>} */
export const DEFAULT_ORDER_STATUS_META = {
  [ORDER_STATUS.PENDING]: { label: 'Pending', tone: 'warning' },
  [ORDER_STATUS.CONFIRMED]: { label: 'Confirmed', tone: 'info' },
  [ORDER_STATUS.PREPARING]: { label: 'Preparing', tone: 'info' },
  [ORDER_STATUS.PROCESSING]: { label: 'Processing', tone: 'info' },
  [ORDER_STATUS.IN_PROGRESS]: { label: 'In progress', tone: 'accent' },
  [ORDER_STATUS.READY]: { label: 'Ready', tone: 'accent' },
  [ORDER_STATUS.OUT_FOR_DELIVERY]: { label: 'Out for delivery', tone: 'accent' },
  [ORDER_STATUS.COMPLETED]: { label: 'Completed', tone: 'success' },
  [ORDER_STATUS.CANCELLED]: { label: 'Cancelled', tone: 'danger' }
};

/**
 * @param {string} status
 * @param {import('../types/models').Workflow} [workflow]
 * @returns {StatusMeta}
 */
export function orderStatusMeta(status, workflow) {
  return workflow?.statuses?.find((item) => item.key === status) || DEFAULT_ORDER_STATUS_META[status] || { label: status, tone: undefined };
}

/** @type {Record<string, string>} */
export const AUDIT_ACTION_LABELS = {
  'business.created': 'Created the business',
  'business.updated': 'Updated the business profile',
  'settings.updated': 'Changed settings',
  'product.created': 'Created a product',
  'product.updated': 'Updated a product',
  'product.price_changed': 'Changed a price',
  'product.deleted': 'Deleted a product',
  'inventory.adjusted': 'Adjusted stock',
  'order.created': 'Order placed',
  'order.status_changed': 'Changed order status',
  'order.cancelled': 'Cancelled an order',
  'order.updated': 'Edited an order',
  'payment.paid': 'Recorded a payment',
  'payment.refunded': 'Recorded a refund',
  'team.member_invited': 'Invited a team member',
  'team.member_updated': 'Changed a team member',
  'team.member_removed': 'Removed a team member',
  'role.created': 'Created a role',
  'role.updated': 'Updated a role',
  'auth.login': 'Signed in',
  'auth.login_failed': 'Failed sign-in',
  'auth.logout': 'Signed out',
  'auth.password_changed': 'Changed password',
  'auth.password_reset': 'Reset password'
};
