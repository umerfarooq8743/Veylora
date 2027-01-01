const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { PLATFORM_ROLE, USER_STATUS, valuesOf } = require('../core/constants/enums');

const addressSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, maxlength: 40, default: 'Home' },
    line1: { type: String, trim: true, maxlength: 200, required: true },
    line2: { type: String, trim: true, maxlength: 200, default: '' },
    area: { type: String, trim: true, maxlength: 100, default: '' },
    city: { type: String, trim: true, maxlength: 100, default: '' },
    postalCode: { type: String, trim: true, maxlength: 20, default: '' },
    phone: { type: String, trim: true, maxlength: 20, default: '' },
    isDefault: { type: Boolean, default: false }
  },
  { timestamps: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    // Field name kept as `password` for compatibility with existing HomeChef records (bcrypt hash).
    password: { type: String, required: true, select: false },
    platformRole: { type: String, enum: valuesOf(PLATFORM_ROLE), default: 'user', index: true },
    // Retained from HomeChef for migration traceability only; never used for authorization.
    legacyRole: { type: String, enum: ['customer', 'chef', 'admin', null], default: null },
    phone: { type: String, trim: true, maxlength: 20, default: '' },
    avatarUrl: { type: String, trim: true, maxlength: 500, default: '' },
    addresses: { type: [addressSchema], default: [] },
    status: { type: String, enum: valuesOf(USER_STATUS), default: 'active', index: true },
    preferences: {
      theme: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
      locale: { type: String, default: 'en' },
      dashboardWidgets: { type: [String], default: undefined },
      notifications: {
        inApp: { type: Boolean, default: true },
        email: { type: Boolean, default: false },
        orderUpdates: { type: Boolean, default: true },
        marketing: { type: Boolean, default: false }
      }
    },
    emailVerifiedAt: { type: Date, default: null },
    emailVerifyTokenHash: { type: String, select: false },
    emailVerifyExpires: { type: Date, select: false },
    resetPasswordTokenHash: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
    failedLoginCount: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, default: null, select: false },
    passwordChangedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    lastBusinessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', default: null }
  },
  { timestamps: true }
);

userSchema.index({ name: 'text', email: 'text' });

userSchema.methods.toPublic = function toPublic() {
  return {
    _id: this._id,
    name: this.name,
    email: this.email,
    phone: this.phone,
    avatarUrl: this.avatarUrl,
    platformRole: this.platformRole,
    addresses: this.addresses,
    preferences: this.preferences,
    emailVerified: Boolean(this.emailVerifiedAt),
    lastBusinessId: this.lastBusinessId,
    createdAt: this.createdAt
  };
};

module.exports = defineModel('User', userSchema);
