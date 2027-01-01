const { z } = require('zod');
const { getBusinessType } = require('../config/businessTypes');
const { ORDER_STATUS, PAYMENT_METHOD, valuesOf } = require('../constants/enums');

/**
 * Business settings registry. Each section owns a zod schema and defaults.
 * Stored settings are partial; reads always deep-merge onto defaults so new
 * settings get safe fallbacks without data migrations.
 */
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const dayHours = z.object({
  day: z.number().int().min(0).max(6),
  open: hhmm,
  close: hhmm,
  closed: z.boolean()
});

const PAYMENT_METHODS = valuesOf(PAYMENT_METHOD);

const sections = {
  general: {
    label: 'General',
    permission: 'settings.update',
    schema: z.object({
      businessHours: z.array(dayHours).max(7),
      dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']),
      acceptingOrders: z.boolean(),
      enforceHours: z.boolean()
    }),
    defaults: () => ({
      businessHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '22:00', closed: false })),
      dateFormat: 'DD/MM/YYYY',
      acceptingOrders: true,
      enforceHours: false
    })
  },
  appearance: {
    label: 'Appearance',
    permission: 'settings.update',
    schema: z.object({
      primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a hex colour like #4f46e5'),
      accentColor: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a hex colour like #4f46e5'),
      radius: z.enum(['sharp', 'soft', 'round']),
      density: z.enum(['compact', 'comfortable'])
    }),
    defaults: () => ({ primaryColor: '#5b4cf0', accentColor: '#f0a23b', radius: 'soft', density: 'comfortable' })
  },
  orders: {
    label: 'Orders',
    permission: 'settings.update',
    schema: z.object({
      autoConfirm: z.boolean(),
      numberPrefix: z.string().trim().regex(/^[A-Z0-9]{1,8}$/, 'Use 1-8 uppercase letters or digits'),
      minimumOrderAmount: z.number().min(0).max(1_000_000),
      customerCancellableStatuses: z.array(z.string().max(40)).max(10),
      requireCustomerPhone: z.boolean()
    }),
    defaults: () => ({
      autoConfirm: false,
      numberPrefix: 'ORD',
      minimumOrderAmount: 0,
      customerCancellableStatuses: [ORDER_STATUS.PENDING],
      requireCustomerPhone: true
    })
  },
  inventory: {
    label: 'Inventory',
    permission: 'settings.update',
    schema: z.object({
      allowNegativeStock: z.boolean(),
      restockOnCancel: z.boolean(),
      defaultLowStockThreshold: z.number().int().min(0).max(100_000),
      hideOutOfStock: z.boolean()
    }),
    defaults: () => ({ allowNegativeStock: false, restockOnCancel: true, defaultLowStockThreshold: 5, hideOutOfStock: false })
  },
  checkout: {
    label: 'Checkout',
    permission: 'settings.update',
    schema: z.object({
      allowDelivery: z.boolean(),
      allowPickup: z.boolean(),
      allowOrderNotes: z.boolean()
    }).refine((value) => value.allowDelivery || value.allowPickup, 'Enable at least delivery or pickup'),
    defaults: () => ({ allowDelivery: true, allowPickup: true, allowOrderNotes: true })
  },
  delivery: {
    label: 'Delivery',
    permission: 'settings.update',
    schema: z.object({
      defaultFee: z.number().min(0).max(1_000_000),
      freeDeliveryThreshold: z.number().min(0).max(100_000_000),
      defaultEstimateMinutes: z.number().int().min(5).max(24 * 60)
    }),
    defaults: () => ({ defaultFee: 0, freeDeliveryThreshold: 0, defaultEstimateMinutes: 45 })
  },
  financial: {
    label: 'Financial',
    permission: 'settings.update',
    schema: z.object({
      invoicePrefix: z.string().trim().regex(/^[A-Z0-9-]{1,10}$/, 'Use uppercase letters, digits or dashes'),
      paymentMethods: z.array(z.enum(PAYMENT_METHODS)).min(1, 'Enable at least one payment method'),
      invoiceFooter: z.string().trim().max(500)
    }),
    defaults: () => ({ invoicePrefix: 'INV', paymentMethods: [PAYMENT_METHOD.COD], invoiceFooter: '' })
  },
  notifications: {
    label: 'Notifications',
    permission: 'settings.update',
    schema: z.object({
      notifyStaffOnNewOrder: z.boolean(),
      notifyLowStock: z.boolean(),
      notifyCustomerOnStatusChange: z.boolean(),
      emailStaffOnNewOrder: z.boolean()
    }),
    defaults: () => ({
      notifyStaffOnNewOrder: true,
      notifyLowStock: true,
      notifyCustomerOnStatusChange: true,
      emailStaffOnNewOrder: false
    })
  },
  customers: {
    label: 'Customers',
    permission: 'settings.update',
    schema: z.object({
      loyaltyEnabled: z.boolean(),
      pointsPerCurrencyUnit: z.number().min(0).max(100),
      repeatCustomerThreshold: z.number().int().min(2).max(100)
    }),
    defaults: () => ({ loyaltyEnabled: false, pointsPerCurrencyUnit: 0.01, repeatCustomerThreshold: 2 })
  },
  advanced: {
    label: 'Advanced',
    permission: 'settings.update',
    schema: z.object({
      labels: z.object({
        product: z.string().trim().min(1).max(30),
        products: z.string().trim().min(1).max(30),
        category: z.string().trim().min(1).max(30)
      }),
      customFields: z
        .array(
          z.object({
            key: z.string().trim().regex(/^[a-z][a-z0-9_]{0,29}$/, 'Use lowercase letters, digits and underscores'),
            label: z.string().trim().min(1).max(60),
            type: z.enum(['text', 'number', 'boolean', 'select']),
            required: z.boolean(),
            options: z.array(z.string().trim().min(1).max(60)).max(30)
          })
        )
        .max(20)
        .refine((fields) => new Set(fields.map((field) => field.key)).size === fields.length, 'Custom field keys must be unique'),
      featureFlags: z.record(z.string().regex(/^[a-z][a-zA-Z0-9_]{0,40}$/), z.boolean())
    }),
    defaults: (business) => ({
      labels: { ...getBusinessType(business?.type).labels },
      customFields: [],
      featureFlags: {}
    })
  },
  localization: {
    label: 'Localization',
    permission: 'settings.update',
    schema: z.object({
      direction: z.enum(['auto', 'ltr', 'rtl']),
      weekStartsOn: z.number().int().min(0).max(6)
    }),
    defaults: () => ({ direction: 'auto', weekStartsOn: 1 })
  }
};

const SECTION_KEYS = Object.freeze(Object.keys(sections));

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mergeDeep(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override === undefined ? base : override;
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    result[key] = isPlainObject(value) && isPlainObject(base[key]) ? mergeDeep(base[key], value) : value;
  }
  return result;
}

function defaultsFor(business) {
  return Object.fromEntries(SECTION_KEYS.map((key) => [key, sections[key].defaults(business)]));
}

/** Resolves effective settings; invalid stored sections fall back to defaults. */
function resolveSettings(business) {
  const stored = isPlainObject(business?.settings) ? business.settings : {};
  return Object.fromEntries(
    SECTION_KEYS.map((key) => {
      const defaults = sections[key].defaults(business);
      const merged = mergeDeep(defaults, stored[key]);
      const parsed = sections[key].schema.safeParse(merged);
      return [key, parsed.success ? parsed.data : defaults];
    })
  );
}

module.exports = { sections, SECTION_KEYS, PAYMENT_METHODS, resolveSettings, defaultsFor, mergeDeep };
