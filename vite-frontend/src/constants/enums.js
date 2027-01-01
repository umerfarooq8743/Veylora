/**
 * Closed sets of values shared with the API. This mirrors
 * `Backend/src/core/constants/enums.js`; `src/test/contract.test.js` fails when they drift.
 * Compare against these constants instead of writing the raw strings in components.
 */

/**
 * @template {Record<string, string>} T
 * @param {T} map
 * @returns {Readonly<T>}
 */
const defineEnum = (map) => Object.freeze(map);

export const ORDER_STATUS = defineEnum(/** @type {const} */ ({
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  PREPARING: 'preparing',
  PROCESSING: 'processing',
  IN_PROGRESS: 'in_progress',
  READY: 'ready',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled'
}));

export const FULFILLMENT_TYPE = defineEnum(/** @type {const} */ ({ DELIVERY: 'delivery', PICKUP: 'pickup' }));
export const PAYMENT_METHOD = defineEnum(/** @type {const} */ ({ COD: 'cod', CASH: 'cash', CARD: 'card' }));

export const PAYMENT_STATUS = defineEnum(/** @type {const} */ ({
  PENDING: 'pending',
  PAID: 'paid',
  FAILED: 'failed',
  REFUNDED: 'refunded',
  PARTIALLY_REFUNDED: 'partially_refunded'
}));

export const PAYMENT_EVENT = defineEnum(/** @type {const} */ ({
  CREATED: 'created',
  PAID: 'paid',
  FAILED: 'failed',
  REFUND: 'refund',
  NOTE: 'note'
}));

export const PRODUCT_STATUS = defineEnum(/** @type {const} */ ({ DRAFT: 'draft', PUBLISHED: 'published', ARCHIVED: 'archived' }));
export const BUSINESS_STATUS = defineEnum(/** @type {const} */ ({ PENDING: 'pending', ACTIVE: 'active', SUSPENDED: 'suspended' }));
export const BRANCH_STATUS = defineEnum(/** @type {const} */ ({ ACTIVE: 'active', INACTIVE: 'inactive' }));
export const MEMBER_STATUS = defineEnum(/** @type {const} */ ({ INVITED: 'invited', ACTIVE: 'active', DISABLED: 'disabled' }));
export const USER_STATUS = defineEnum(/** @type {const} */ ({ ACTIVE: 'active', DISABLED: 'disabled' }));
export const PLATFORM_ROLE = defineEnum(/** @type {const} */ ({ USER: 'user', SUPER_ADMIN: 'super_admin' }));
export const CUSTOMER_STATUS = defineEnum(/** @type {const} */ ({ ACTIVE: 'active', BLOCKED: 'blocked' }));
export const COUPON_TYPE = defineEnum(/** @type {const} */ ({ PERCENTAGE: 'percentage', FIXED: 'fixed' }));

/** @type {readonly string[]} */
export const TERMINAL_ORDER_STATUSES = Object.freeze([ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED]);
/** Payments that still hold money that can be given back. @type {readonly string[]} */
export const REFUNDABLE_PAYMENT_STATUSES = Object.freeze([PAYMENT_STATUS.PAID, PAYMENT_STATUS.PARTIALLY_REFUNDED]);

/** @param {string} status */
export const isTerminalStatus = (status) => TERMINAL_ORDER_STATUSES.includes(status);
