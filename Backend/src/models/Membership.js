const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { SYSTEM_ROLES } = require('../core/permissions/catalogue');
const { MEMBER_STATUS, valuesOf } = require('../core/constants/enums');

/**
 * Links a user to a business with exactly one role (system key or custom role) and an
 * optional branch scope. An empty branchIds array means "all branches".
 */
const membershipSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    role: { type: String, enum: [...Object.keys(SYSTEM_ROLES), 'custom'], required: true },
    customRoleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Role', default: null },
    branchIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Branch' }], default: [] },
    status: { type: String, enum: valuesOf(MEMBER_STATUS), default: 'active', index: true },
    inviteEmail: { type: String, lowercase: true, trim: true, maxlength: 254, default: null },
    inviteTokenHash: { type: String, select: false },
    inviteExpiresAt: { type: Date, default: null },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    joinedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

membershipSchema.index(
  { businessId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } }
);
membershipSchema.index(
  { businessId: 1, inviteEmail: 1 },
  { unique: true, partialFilterExpression: { status: 'invited' } }
);
membershipSchema.index({ userId: 1, status: 1 });

module.exports = defineModel('Membership', membershipSchema);
