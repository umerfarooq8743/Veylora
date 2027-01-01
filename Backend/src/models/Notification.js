const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', default: null },
    type: {
      type: String,
      enum: ['order', 'inventory', 'team', 'system', 'review', 'payment'],
      required: true
    },
    title: { type: String, required: true, maxlength: 160 },
    body: { type: String, maxlength: 500, default: '' },
    link: { type: String, maxlength: 300, default: '' },
    readAt: { type: Date, default: null },
    /** Unique per recipient: prevents duplicate notifications for the same event. */
    dedupeKey: { type: String, required: true, maxlength: 200 }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

notificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
// Notification history is retained for 180 days.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600 });

module.exports = defineModel('Notification', notificationSchema);
