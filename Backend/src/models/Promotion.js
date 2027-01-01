const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');

/** Storefront banners and campaigns, optionally linked to a coupon. */
const promotionSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    subtitle: { type: String, trim: true, maxlength: 300, default: '' },
    imageUrl: { type: String, trim: true, maxlength: 500, default: '' },
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', default: null },
    productIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }], default: [] },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 }
  },
  { timestamps: true }
);

module.exports = defineModel('Promotion', promotionSchema);
