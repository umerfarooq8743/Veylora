const express = require('express');
const { ok, created, noContent } = require('../../core/http/response');
const { validate, z, objectId, email, pagination, requiredText, trimmed, patchOf } = require('../../core/validation');
const { requirePermission } = require('../../core/middleware/tenant');
const { authenticate } = require('../../core/middleware/authenticate');
const { isValidPermission, ASSIGNABLE_SYSTEM_ROLES } = require('../../core/permissions/catalogue');
const audit = require('../audit/audit.service');
const service = require('./team.service');
const { MEMBER_STATUS, valuesOf } = require('../../core/constants/enums');

const roleAssignment = z
  .object({
    role: z.enum([...ASSIGNABLE_SYSTEM_ROLES, 'custom']),
    customRoleId: objectId.optional(),
    branchIds: z.array(objectId).max(100).default([])
  })
  .refine((value) => value.role !== 'custom' || value.customRoleId, { message: 'Choose a custom role', path: ['customRoleId'] });

const roleBody = z.object({
  name: requiredText(60),
  description: trimmed(300).default(''),
  permissions: z.array(z.string().refine(isValidPermission, 'Unknown permission')).min(1, 'Select at least one permission').max(100)
});

/** /api/businesses/:businessId/team */
const team = express.Router({ mergeParams: true });

team.get(
  '/members',
  requirePermission('team.read', 'team.manage'),
  validate({ query: pagination.extend({ status: z.enum(valuesOf(MEMBER_STATUS)).optional() }) }),
  async (req, res) => {
    const result = await service.listMembers(req.tenant, req.valid.query);
    return ok(res, result.items, result.meta);
  }
);

team.post(
  '/invitations',
  requirePermission('team.manage'),
  validate({ body: z.intersection(z.object({ email }), roleAssignment) }),
  async (req, res) => created(res, await service.invite(req.tenant, req.valid.body, audit.contextFromRequest(req)))
);

team.patch(
  '/members/:membershipId',
  requirePermission('team.manage'),
  validate({
    params: z.object({ membershipId: objectId }),
    body: z
      .object({
        role: z.enum([...ASSIGNABLE_SYSTEM_ROLES, 'custom']).optional(),
        customRoleId: objectId.optional(),
        branchIds: z.array(objectId).max(100).optional(),
        status: z.enum(['active', 'disabled']).optional()
      })
      .refine((value) => value.role !== 'custom' || value.customRoleId, { message: 'Choose a custom role', path: ['customRoleId'] })
  }),
  async (req, res) =>
    ok(res, await service.updateMember(req.tenant, req.valid.params.membershipId, req.valid.body, audit.contextFromRequest(req)))
);

team.delete(
  '/members/:membershipId',
  requirePermission('team.manage'),
  validate({ params: z.object({ membershipId: objectId }) }),
  async (req, res) => {
    await service.removeMember(req.tenant, req.valid.params.membershipId, audit.contextFromRequest(req));
    return noContent(res);
  }
);

team.get('/roles', requirePermission('team.read', 'team.manage', 'roles.manage'), async (req, res) => ok(res, await service.listRoles(req.tenant)));

team.post('/roles', requirePermission('roles.manage'), validate({ body: roleBody }), async (req, res) =>
  created(res, await service.saveRole(req.tenant, null, req.valid.body, audit.contextFromRequest(req)))
);

team.patch(
  '/roles/:roleId',
  requirePermission('roles.manage'),
  validate({ params: z.object({ roleId: objectId }), body: patchOf(roleBody.shape) }),
  async (req, res) => ok(res, await service.saveRole(req.tenant, req.valid.params.roleId, req.valid.body, audit.contextFromRequest(req)))
);

team.delete('/roles/:roleId', requirePermission('roles.manage'), validate({ params: z.object({ roleId: objectId }) }), async (req, res) => {
  await service.deleteRole(req.tenant, req.valid.params.roleId, audit.contextFromRequest(req));
  return noContent(res);
});

/** /api/invitations — invitee side (not tenant-scoped). */
const invitations = express.Router();
const tokenSchema = z.object({ token: z.string().min(20).max(200) });

invitations.get('/preview', validate({ query: tokenSchema }), async (req, res) => ok(res, await service.previewInvitation(req.valid.query.token)));

invitations.post('/accept', authenticate, validate({ body: tokenSchema }), async (req, res) =>
  ok(res, await service.acceptInvitation(req.user, req.valid.body.token, audit.contextFromRequest(req)))
);

module.exports = { team, invitations };
