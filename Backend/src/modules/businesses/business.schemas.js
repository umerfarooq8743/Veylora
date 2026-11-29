const { z, trimmed, requiredText, email } = require('../../core/validation');
const { BUSINESS_TYPE_KEYS, ALL_MODULES } = require('../../core/config/businessTypes');

const url = z.union([z.string().trim().max(500).regex(/^(https?:\/\/|\/uploads\/)/, 'Must be an http(s) URL or uploaded file'), z.literal('')]);

const isValidTimezone = (value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const businessFields = {
  name: requiredText(120),
  type: z.enum(BUSINESS_TYPE_KEYS),
  description: trimmed(2000),
  logoUrl: url,
  coverUrl: url,
  contact: z.object({
    email: z.union([email, z.literal('')]).default(''),
    phone: trimmed(20).default(''),
    website: z.union([z.string().trim().url().max(300), z.literal('')]).default('')
  }),
  address: z.object({
    line1: trimmed(200).default(''),
    city: trimmed(100).default(''),
    state: trimmed(100).default(''),
    country: trimmed(100).default(''),
    postalCode: trimmed(20).default('')
  }),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter ISO currency code'),
  timezone: z.string().trim().max(64).refine(isValidTimezone, 'Unknown timezone'),
  locale: z.string().trim().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/, 'Use a locale like en-PK'),
  tax: z.object({
    enabled: z.boolean(),
    label: trimmed(30).default('Tax'),
    rate: z.number().min(0).max(100),
    inclusive: z.boolean(),
    registrationNumber: trimmed(60).default('')
  }),
  modules: z.array(z.enum(ALL_MODULES)).max(ALL_MODULES.length)
};

const createBusinessSchema = z.object({
  ...businessFields,
  description: businessFields.description.default(''),
  logoUrl: businessFields.logoUrl.default(''),
  coverUrl: businessFields.coverUrl.default(''),
  contact: businessFields.contact.default({ email: '', phone: '', website: '' }),
  address: businessFields.address.default({ line1: '', city: '', state: '', country: '', postalCode: '' }),
  currency: businessFields.currency.default('PKR'),
  timezone: businessFields.timezone.default('Asia/Karachi'),
  locale: businessFields.locale.default('en-PK'),
  tax: businessFields.tax.optional(),
  modules: businessFields.modules.optional(),
  branchName: trimmed(120).optional()
});

const updateBusinessSchema = z.object(businessFields).partial();

module.exports = { createBusinessSchema, updateBusinessSchema };
