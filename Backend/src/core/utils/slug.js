const crypto = require('crypto');

function slugify(value, max = 60) {
  const slug = String(value || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return slug || 'item';
}

/** Returns a slug unique for `model` within `scope`, appending a short suffix on collision. */
async function uniqueSlug(model, value, scope = {}, excludeId = null) {
  const base = slugify(value);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${crypto.randomBytes(2).toString('hex')}`;
    /** @type {import('../../types').MongoFilter} */
    const filter = { ...scope, slug: candidate };
    if (excludeId) filter._id = { $ne: excludeId };
    if (!(await model.exists(filter))) return candidate;
  }
  return `${base}-${crypto.randomBytes(4).toString('hex')}`;
}

module.exports = { slugify, uniqueSlug };
