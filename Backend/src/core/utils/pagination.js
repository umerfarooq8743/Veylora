const { escapeRegex } = require('../validation');

/**
 * Converts "-createdAt" / "name" style sort strings to a Mongo sort object,
 * restricted to an allowlist so clients cannot sort on arbitrary/internal fields.
 */
function parseSort(sort, allowed, fallback = { createdAt: -1 }) {
  if (!sort) return fallback;
  const direction = sort.startsWith('-') ? -1 : 1;
  const field = sort.replace(/^-/, '');
  if (!allowed.includes(field)) return fallback;
  return { [field]: direction, _id: direction };
}

function searchFilter(q, fields) {
  if (!q) return {};
  const pattern = new RegExp(escapeRegex(q), 'i');
  return { $or: fields.map((field) => ({ [field]: pattern })) };
}

async function paginate(model, filter, { page = 1, limit = 20, sort = { createdAt: -1 }, select, populate, lean = true }) {
  const skip = (page - 1) * limit;
  let query = model.find(filter).sort(sort).skip(skip).limit(limit);
  if (select) query = query.select(select);
  if (populate) query = query.populate(populate);
  if (lean) query = query.lean();
  const [items, total] = await Promise.all([query, model.countDocuments(filter)]);
  return {
    items,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
  };
}

module.exports = { parseSort, searchFilter, paginate };
