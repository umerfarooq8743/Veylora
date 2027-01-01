const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    refreshTokenHash: { type: String, required: true, select: false },
    // Hashes of the tokens the current one replaced. Presenting one again signals token theft,
    // except right after `rotatedAt`, when the browser may never have received the new token.
    retiredTokenHashes: { type: [String], select: false },
    rotatedAt: { type: Date, default: null },
    userAgent: { type: String, maxlength: 300, default: '' },
    ip: { type: String, maxlength: 64, default: '' },
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null }
  },
  { timestamps: true }
);

// MongoDB removes expired sessions automatically.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = defineModel('Session', sessionSchema);
