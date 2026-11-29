const express = require('express');
const { created } = require('../../core/http/response');
const { errors } = require('../../core/http/errors');
const { validate, z } = require('../../core/validation');
const { requirePermission } = require('../../core/middleware/tenant');
const { imageUpload, saveImage } = require('../../integrations/storage');
const audit = require('../audit/audit.service');

/** POST /api/businesses/:businessId/uploads?purpose=product|logo|cover|promotion */
const businessUploads = express.Router({ mergeParams: true });
businessUploads.post(
  '/',
  requirePermission('products.create', 'products.update', 'products.update_own', 'business.update', 'promotions.manage'),
  validate({ query: z.object({ purpose: z.enum(['product', 'logo', 'cover', 'promotion']).default('product') }) }),
  imageUpload,
  async (req, res) => {
    if (!req.file) throw errors.badRequest('Attach an image in the "file" field.');
    const purpose = req.valid.query.purpose;
    if (['logo', 'cover'].includes(purpose) && !req.tenant.can('business.update')) throw errors.forbidden();
    const stored = await saveImage(req.file.buffer, `${req.tenant.businessId}-${purpose}`);
    await audit.record(audit.contextFromRequest(req), { action: 'file.uploaded', resourceType: 'file', resourceId: stored.key, metadata: { purpose, size: stored.size } });
    return created(res, { url: stored.url, size: stored.size, mime: stored.mime });
  }
);

/** POST /api/me/avatar */
const avatarUpload = express.Router();
avatarUpload.post('/', imageUpload, async (req, res) => {
  if (!req.file) throw errors.badRequest('Attach an image in the "file" field.');
  const stored = await saveImage(req.file.buffer, 'avatars');
  req.user.avatarUrl = stored.url;
  await req.user.save();
  return created(res, { url: stored.url });
});

module.exports = { businessUploads, avatarUpload };
