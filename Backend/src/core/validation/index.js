const mongoose = require('mongoose');
const { z } = require('zod');
const { errors } = require('../http/errors');

const objectId = z
  .string()
  .trim()
  .refine((value) => mongoose.isValidObjectId(value) && /^[a-f\d]{24}$/i.test(value), 'Invalid identifier');

const optionalObjectId = z.union([objectId, z.literal(''), z.null()]).optional().transform((v) => v || null);

const money = z.coerce
  .number()
  .finite()
  .min(0, 'Must be zero or more')
  .max(100_000_000, 'Amount is too large')
  .transform((value) => Math.round(value * 100) / 100);

const trimmed = (max = 200) => z.string().trim().max(max);
const requiredText = (max = 200) => z.string().trim().min(1, 'Required').max(max);

const email = z.string().trim().toLowerCase().max(254).email('Enter a valid email address');

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), 'Password must contain letters and numbers');

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9\s-]{7,20}$/, 'Enter a valid phone number')
  .transform((value) => value.replace(/[\s-]/g, ''));

const boolish = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

const pagination = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
  sort: z.string().trim().max(40).optional()
});

const dateRange = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional()
});

function stripDefault(schema) {
  let current = schema;
  while (current?._zod?.def?.type === 'default' || current?._zod?.def?.type === 'prefault') {
    current = current._zod.def.innerType;
  }
  return current;
}

/**
 * Builds a PATCH schema from a create shape. Zod 4 applies `.default()` even inside
 * `.partial()`, which would silently overwrite stored fields on partial updates;
 * this strips top-level defaults so omitted fields stay untouched.
 */
function patchOf(shape) {
  return z.object(Object.fromEntries(Object.entries(shape).map(([key, schema]) => [key, stripDefault(schema).optional()])));
}

function formatIssues(error) {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

/**
 * Validates request parts against zod schemas. Parsed values are placed on `req.valid`
 * (Express 5 exposes req.query as a read-only getter, so we never mutate it).
 */
function validate(schemas) {
  return (req, _res, next) => {
    req.valid = req.valid || {};
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) return next(errors.validation(formatIssues(result.error)));
      req.valid[part] = result.data;
    }
    return next();
  };
}

function parseOrThrow(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw errors.validation(formatIssues(result.error));
  return result.data;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = {
  z,
  objectId,
  optionalObjectId,
  money,
  trimmed,
  requiredText,
  email,
  password,
  phone,
  boolish,
  pagination,
  dateRange,
  validate,
  parseOrThrow,
  formatIssues,
  patchOf,
  escapeRegex
};
