/**
 * Single source of truth for every closed set of values used by models, validation and
 * services. Mongoose `enum` and zod `z.enum` both read these through `valuesOf()`, so a
 * value can never be accepted by one layer and rejected by the other.
 *
 * The web app mirrors these in `vite-frontend/src/constants/enums.js`; a contract test
 * there fails when the two drift apart.
 */

/**
 * @template {Record<string, string>} T
 * @param {T} map
 * @returns {Readonly<T>}
 */
const defineEnum = (map) => Object.freeze(map);

/**
 * The enum's values as a non-empty tuple, the shape `z.enum` needs.
 * @template {string} V
 * @param {Readonly<Record<string, V>>} map
 * @returns {[V, ...V[]]}
 */
const valuesOf = (map) => /** @type {[V, ...V[]]} */ (Object.values(map));

const ORDER_STATUS = defineEnum(/** @type {const} */ ({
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

const FULFILLMENT_TYPE = defineEnum(/** @type {const} */ ({ DELIVERY: 'delivery', PICKUP: 'pickup' }));
const PAYMENT_METHOD = defineEnum(/** @type {const} */ ({ COD: 'cod', CASH: 'cash', CARD: 'card' }));

const PAYMENT_STATUS = defineEnum(/** @type {const} */ ({
  PENDING: 'pending',
  PAID: 'paid',
  FAILED: 'failed',
  REFUNDED: 'refunded',
  PARTIALLY_REFUNDED: 'partially_refunded'
}));

const PAYMENT_EVENT = defineEnum(/** @type {const} */ ({
  CREATED: 'created',
  PAID: 'paid',
  FAILED: 'failed',
  REFUND: 'refund',
  NOTE: 'note'
}));

const INVENTORY_STATE = defineEnum(/** @type {const} */ ({
  NONE: 'none',
  RESERVED: 'reserved',
  COMMITTED: 'committed',
  RELEASED: 'released',
  RESTORED: 'restored'
}));

const PRODUCT_STATUS = defineEnum(/** @type {const} */ ({ DRAFT: 'draft', PUBLISHED: 'published', ARCHIVED: 'archived' }));
const BUSINESS_STATUS = defineEnum(/** @type {const} */ ({ PENDING: 'pending', ACTIVE: 'active', SUSPENDED: 'suspended' }));
const BRANCH_STATUS = defineEnum(/** @type {const} */ ({ ACTIVE: 'active', INACTIVE: 'inactive' }));
const MEMBER_STATUS = defineEnum(/** @type {const} */ ({ INVITED: 'invited', ACTIVE: 'active', DISABLED: 'disabled' }));
const USER_STATUS = defineEnum(/** @type {const} */ ({ ACTIVE: 'active', DISABLED: 'disabled' }));
const PLATFORM_ROLE = defineEnum(/** @type {const} */ ({ USER: 'user', SUPER_ADMIN: 'super_admin' }));
const CUSTOMER_STATUS = defineEnum(/** @type {const} */ ({ ACTIVE: 'active', BLOCKED: 'blocked' }));
const COUPON_TYPE = defineEnum(/** @type {const} */ ({ PERCENTAGE: 'percentage', FIXED: 'fixed' }));
const REDEMPTION_STATUS = defineEnum(/** @type {const} */ ({ ACTIVE: 'active', VOID: 'void' }));

/** @type {readonly string[]} */
const TERMINAL_ORDER_STATUSES = Object.freeze([ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED]);
/** Methods settled by hand when the order is handed over. @type {readonly string[]} */
const MANUAL_PAYMENT_METHODS = Object.freeze([PAYMENT_METHOD.COD, PAYMENT_METHOD.CASH]);
/** Payments that still hold money that can be given back. @type {readonly string[]} */
const REFUNDABLE_PAYMENT_STATUSES = Object.freeze([PAYMENT_STATUS.PAID, PAYMENT_STATUS.PARTIALLY_REFUNDED]);

/** @param {string} status */
const isTerminalStatus = (status) => TERMINAL_ORDER_STATUSES.includes(status);

module.exports = {
  ORDER_STATUS,
  FULFILLMENT_TYPE,
  PAYMENT_METHOD,
  PAYMENT_STATUS,
  PAYMENT_EVENT,
  INVENTORY_STATE,
  PRODUCT_STATUS,
  BUSINESS_STATUS,
  BRANCH_STATUS,
  MEMBER_STATUS,
  USER_STATUS,
  PLATFORM_ROLE,
  CUSTOMER_STATUS,
  COUPON_TYPE,
  REDEMPTION_STATUS,
  TERMINAL_ORDER_STATUSES,
  MANUAL_PAYMENT_METHODS,
  REFUNDABLE_PAYMENT_STATUSES,
  isTerminalStatus,
  valuesOf
};
