const { AuditLog } = require('../../models');
const { logger } = require('../../core/logger');

const SENSITIVE = /pass(word)?|token|secret|hash|card|cvv|authorization/i;

function sanitize(value, depth = 0) {
  if (value === null || value === undefined) return value ?? null;
  if (depth > 3) return '[truncated]';
  if (value instanceof Date) return value;
  if (typeof value === 'object' && typeof value.toHexString === 'function') return value.toHexString();
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitize(item, depth + 1));
  if (typeof value === 'object') {
    const source = typeof value.toObject === 'function' ? value.toObject() : value;
    return Object.fromEntries(
      Object.entries(source)
        .filter(([key]) => !SENSITIVE.test(key) && key !== '__v')
        .map(([key, item]) => [key, sanitize(item, depth + 1)])
    );
  }
  if (typeof value === 'string' && value.length > 500) return `${value.slice(0, 500)}…`;
  return value;
}

/** Returns { before, after } containing only the listed fields that changed. */
function diff(before, after, fields) {
  const changedBefore = {};
  const changedAfter = {};
  for (const field of fields) {
    const previous = before?.[field];
    const next = after?.[field];
    if (JSON.stringify(sanitize(previous)) !== JSON.stringify(sanitize(next))) {
      changedBefore[field] = previous;
      changedAfter[field] = next;
    }
  }
  return { before: changedBefore, after: changedAfter, changed: Object.keys(changedAfter) };
}

function contextFromRequest(req) {
  return {
    actorId: req.user?._id || null,
    actorName: req.user?.name || '',
    actorEmail: req.user?.email || '',
    businessId: req.tenant?.businessId || null,
    ip: req.ip || '',
    userAgent: String(req.get?.('user-agent') || '').slice(0, 300)
  };
}

/**
 * Records an audit entry. Audit failures are logged loudly but never break the
 * business operation that already succeeded.
 */
async function record(context, entry) {
  try {
    await AuditLog.create({
      ...context,
      ...entry,
      businessId: entry.businessId ?? context.businessId ?? null,
      resourceId: entry.resourceId ? String(entry.resourceId) : null,
      before: sanitize(entry.before ?? null),
      after: sanitize(entry.after ?? null),
      metadata: sanitize(entry.metadata ?? null)
    });
  } catch (error) {
    logger.error('Failed to write audit log entry', { action: entry.action, error });
  }
}

module.exports = { record, diff, sanitize, contextFromRequest };
