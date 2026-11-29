const { Membership, Role, User, Branch, Business } = require('../../models');
const { errors } = require('../../core/http/errors');
const { SYSTEM_ROLES, ASSIGNABLE_SYSTEM_ROLES } = require('../../core/permissions/catalogue');
const { escapeRegex } = require('../../core/validation');
const { config } = require('../../config/env');
const { sendEmail, isDeliveryConfigured } = require('../../integrations/email');
const { randomToken, hashToken } = require('../auth/tokens');
const bus = require('../../core/events/bus');
const audit = require('../audit/audit.service');

const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

/**
 * Privilege-escalation guard: a member can only grant roles whose permissions are a
 * subset of their own, and only owners (or platform admins) can grant the admin role.
 */
async function assertCanGrant(tenant, { role, customRoleId }) {
  if (role === 'owner') throw errors.forbidden('Ownership cannot be granted through team management.');
  if (role === 'custom') {
    const custom = await Role.findOne({ _id: customRoleId, businessId: tenant.businessId }).lean();
    if (!custom) throw errors.badRequest('Custom role not found in this business.');
    const exceeding = custom.permissions.filter((permission) => !tenant.can(permission));
    if (exceeding.length) throw errors.forbidden('You cannot grant permissions you do not have.', 'PRIVILEGE_ESCALATION');
    return;
  }
  if (!ASSIGNABLE_SYSTEM_ROLES.includes(role)) throw errors.badRequest('Unknown role.');
  if (role === 'admin' && !tenant.isPlatformAdmin && tenant.role !== 'owner') {
    throw errors.forbidden('Only the business owner can grant the admin role.', 'PRIVILEGE_ESCALATION');
  }
  const exceeding = SYSTEM_ROLES[role].permissions.filter((permission) => !tenant.can(permission));
  if (exceeding.length) throw errors.forbidden('You cannot grant permissions you do not have.', 'PRIVILEGE_ESCALATION');
}

async function assertBranches(tenant, branchIds = []) {
  if (!branchIds.length) {
    if (tenant.branchScope) throw errors.forbidden('You can only assign members to your own branches.');
    return;
  }
  const count = await Branch.countDocuments({ _id: { $in: branchIds }, businessId: tenant.businessId });
  if (count !== new Set(branchIds.map(String)).size) throw errors.badRequest('Some branches do not belong to this business.');
  if (tenant.branchScope && branchIds.some((id) => !tenant.branchScope.includes(String(id)))) {
    throw errors.forbidden('You can only assign members to your own branches.');
  }
}

async function listMembers(tenant, { q, status, page, limit }) {
  const filter = { businessId: tenant.businessId };
  if (status) filter.status = status;
  let memberships = await Membership.find(filter)
    .populate('userId', 'name email avatarUrl lastLoginAt status')
    .populate('customRoleId', 'name')
    .sort({ createdAt: 1 })
    .lean();
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    memberships = memberships.filter((m) => pattern.test(m.userId?.name || '') || pattern.test(m.userId?.email || m.inviteEmail || ''));
  }
  const total = memberships.length;
  const items = memberships.slice((page - 1) * limit, page * limit).map((membership) => ({
    _id: membership._id,
    user: membership.userId,
    email: membership.userId?.email || membership.inviteEmail,
    role: membership.role,
    roleName: membership.role === 'custom' ? membership.customRoleId?.name : SYSTEM_ROLES[membership.role]?.name,
    customRoleId: membership.customRoleId?._id || null,
    branchIds: membership.branchIds,
    status: membership.status,
    inviteExpiresAt: membership.inviteExpiresAt,
    joinedAt: membership.joinedAt,
    createdAt: membership.createdAt
  }));
  return { items, meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

async function invite(tenant, input, ctx) {
  await assertCanGrant(tenant, input);
  await assertBranches(tenant, input.branchIds);

  const existingUser = await User.findOne({ email: input.email }).lean();
  if (existingUser && (await Membership.exists({ businessId: tenant.businessId, userId: existingUser._id }))) {
    throw errors.conflict('This person is already a member of the business.', 'ALREADY_MEMBER');
  }
  await Membership.deleteMany({ businessId: tenant.businessId, inviteEmail: input.email, status: 'invited' });

  const token = randomToken(32);
  const membership = await Membership.create({
    businessId: tenant.businessId,
    role: input.role,
    customRoleId: input.role === 'custom' ? input.customRoleId : null,
    branchIds: input.branchIds,
    status: 'invited',
    inviteEmail: input.email,
    inviteTokenHash: hashToken(token),
    inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
    invitedBy: ctx.actorId
  });

  const inviteUrl = `${config.appUrl}/invitations/accept?token=${token}`;
  const email = await sendEmail({
    to: input.email,
    subject: `You're invited to join ${tenant.business.name} on Veylora`,
    text: `${ctx.actorName || 'A teammate'} invited you to join ${tenant.business.name}.\n\nAccept the invitation:\n${inviteUrl}\n\nThis link expires in 7 days.`
  });

  await audit.record(ctx, {
    action: 'team.member_invited',
    resourceType: 'membership',
    resourceId: membership._id,
    after: { email: input.email, role: input.role, customRoleId: membership.customRoleId, branchIds: input.branchIds }
  });
  if (existingUser) {
    bus.emit('team.invited', { userId: existingUser._id, businessId: tenant.businessId, businessName: tenant.business.name, membershipId: membership._id });
  }

  // When no email provider is configured, the inviter receives the link to share directly.
  return {
    membershipId: membership._id,
    emailDelivered: Boolean(email.delivered),
    inviteUrl: isDeliveryConfigured() ? undefined : inviteUrl
  };
}

async function previewInvitation(token) {
  const membership = await Membership.findOne({ inviteTokenHash: hashToken(token), status: 'invited', inviteExpiresAt: { $gt: new Date() } })
    .populate('businessId', 'name logoUrl type')
    .lean();
  if (!membership) throw errors.notFound('Invitation');
  return {
    business: membership.businessId,
    email: membership.inviteEmail,
    role: membership.role,
    roleName: SYSTEM_ROLES[membership.role]?.name || 'Custom role',
    expiresAt: membership.inviteExpiresAt
  };
}

async function acceptInvitation(user, token, ctx) {
  const membership = await Membership.findOne({
    inviteTokenHash: hashToken(token),
    status: 'invited',
    inviteExpiresAt: { $gt: new Date() }
  }).select('+inviteTokenHash');
  if (!membership) throw errors.notFound('Invitation');
  if (membership.inviteEmail !== user.email) {
    throw errors.forbidden('This invitation was sent to a different email address.', 'INVITE_EMAIL_MISMATCH');
  }
  if (await Membership.exists({ businessId: membership.businessId, userId: user._id })) {
    throw errors.conflict('You are already a member of this business.', 'ALREADY_MEMBER');
  }
  membership.userId = user._id;
  membership.status = 'active';
  membership.joinedAt = new Date();
  membership.inviteTokenHash = undefined;
  membership.inviteExpiresAt = null;
  await membership.save();
  await User.updateOne({ _id: user._id }, { lastBusinessId: membership.businessId });
  await audit.record({ ...ctx, businessId: membership.businessId }, { action: 'team.invitation_accepted', resourceType: 'membership', resourceId: membership._id });
  return Business.findById(membership.businessId).select('name slug type logoUrl').lean();
}

async function loadMember(tenant, membershipId) {
  const membership = await Membership.findOne({ _id: membershipId, businessId: tenant.businessId });
  if (!membership) throw errors.notFound('Team member');
  return membership;
}

async function updateMember(tenant, membershipId, input, ctx) {
  const membership = await loadMember(tenant, membershipId);
  if (membership.role === 'owner' && !tenant.isPlatformAdmin) throw errors.forbidden('The owner membership cannot be changed.');
  if (membership.userId && String(membership.userId) === String(ctx.actorId)) {
    throw errors.forbidden('You cannot change your own role or access.');
  }
  if (tenant.branchScope && !membership.branchIds.some((id) => tenant.branchScope.includes(String(id)))) {
    throw errors.notFound('Team member');
  }

  const before = { role: membership.role, customRoleId: membership.customRoleId, branchIds: membership.branchIds, status: membership.status };
  if (input.role) {
    await assertCanGrant(tenant, { role: input.role, customRoleId: input.customRoleId });
    membership.role = input.role;
    membership.customRoleId = input.role === 'custom' ? input.customRoleId : null;
  }
  if (input.branchIds) {
    await assertBranches(tenant, input.branchIds);
    membership.branchIds = input.branchIds;
  }
  if (input.status) {
    if (membership.status === 'invited') throw errors.badRequest('Pending invitations cannot be activated manually.');
    membership.status = input.status;
  }
  await membership.save();
  await audit.record(ctx, {
    action: 'team.member_updated',
    resourceType: 'membership',
    resourceId: membership._id,
    before,
    after: { role: membership.role, customRoleId: membership.customRoleId, branchIds: membership.branchIds, status: membership.status }
  });
  return membership;
}

async function removeMember(tenant, membershipId, ctx) {
  const membership = await loadMember(tenant, membershipId);
  if (membership.role === 'owner') throw errors.forbidden('The owner cannot be removed.');
  if (membership.userId && String(membership.userId) === String(ctx.actorId)) throw errors.forbidden('You cannot remove yourself.');
  await Membership.deleteOne({ _id: membership._id, businessId: tenant.businessId });
  await audit.record(ctx, {
    action: membership.status === 'invited' ? 'team.invitation_revoked' : 'team.member_removed',
    resourceType: 'membership',
    resourceId: membership._id,
    before: { role: membership.role, userId: membership.userId, email: membership.inviteEmail }
  });
}

// ----- Roles -----

async function listRoles(tenant) {
  const custom = await Role.find({ businessId: tenant.businessId }).sort({ name: 1 }).lean();
  const counts = await Membership.aggregate([
    { $match: { businessId: tenant.businessId } },
    { $group: { _id: { role: '$role', customRoleId: '$customRoleId' }, count: { $sum: 1 } } }
  ]);
  const countFor = (role, customRoleId = null) =>
    counts.find((row) => row._id.role === role && String(row._id.customRoleId || '') === String(customRoleId || ''))?.count || 0;
  return {
    system: Object.values(SYSTEM_ROLES).map((role) => ({ ...role, system: true, memberCount: countFor(role.key) })),
    custom: custom.map((role) => ({ ...role, system: false, memberCount: countFor('custom', role._id) }))
  };
}

async function saveRole(tenant, roleId, input, ctx) {
  const exceeding = (input.permissions || []).filter((permission) => !tenant.can(permission));
  if (exceeding.length) throw errors.forbidden('You cannot grant permissions you do not have.', 'PRIVILEGE_ESCALATION');

  if (!roleId) {
    const role = await Role.create({ ...input, businessId: tenant.businessId, createdBy: ctx.actorId });
    await audit.record(ctx, { action: 'role.created', resourceType: 'role', resourceId: role._id, after: input });
    return role;
  }
  const role = await Role.findOne({ _id: roleId, businessId: tenant.businessId });
  if (!role) throw errors.notFound('Role');
  const before = { name: role.name, permissions: role.permissions };
  role.set(input);
  await role.save();
  await audit.record(ctx, { action: 'role.updated', resourceType: 'role', resourceId: role._id, before, after: { name: role.name, permissions: role.permissions } });
  return role;
}

async function deleteRole(tenant, roleId, ctx) {
  const role = await Role.findOne({ _id: roleId, businessId: tenant.businessId });
  if (!role) throw errors.notFound('Role');
  if (await Membership.exists({ businessId: tenant.businessId, customRoleId: role._id })) {
    throw errors.conflict('Reassign members using this role before deleting it.', 'ROLE_IN_USE');
  }
  await Role.deleteOne({ _id: role._id });
  await audit.record(ctx, { action: 'role.deleted', resourceType: 'role', resourceId: role._id, before: { name: role.name, permissions: role.permissions } });
}

module.exports = {
  listMembers,
  invite,
  previewInvitation,
  acceptInvitation,
  updateMember,
  removeMember,
  listRoles,
  saveRole,
  deleteRole,
  assertCanGrant
};
