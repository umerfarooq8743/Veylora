const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { COUPON_TYPE, REDEMPTION_STATUS, valuesOf } = require('../core/constants/enums');

const couponSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    code: { type: String, required: true, uppercase: true, trim: true, maxlength: 30 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    type: { type: String, enum: valuesOf(COUPON_TYPE), required: true },
    value: { type: Number, required: true, min: 0 },
    maxDiscount: { type: Number, min: 0, default: null },
    minimumOrderAmount: { type: Number, min: 0, default: 0 },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    usageLimit: { type: Number, min: 1, default: null },
    perCustomerLimit: { type: Number, min: 1, default: 1 },
    usedCount: { type: Number, min: 0, default: 0 },
    productIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }], default: [] },
    customerIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);

couponSchema.index({ businessId: 1, code: 1 }, { unique: true });

const redemptionSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    discount: { type: Number, min: 0, default: 0 },
    status: { type: String, enum: valuesOf(REDEMPTION_STATUS), default: 'active' }
  },
  { timestamps: true }
);

redemptionSchema.index({ couponId: 1, customerId: 1, status: 1 });
redemptionSchema.index({ orderId: 1 }, { unique: true, partialFilterExpression: { orderId: { $type: 'objectId' } } });

const Coupon = defineModel('Coupon', couponSchema);
const CouponRedemption = defineModel('CouponRedemption', redemptionSchema);

module.exports = { Coupon, CouponRedemption };
