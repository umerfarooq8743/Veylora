const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { PAYMENT_EVENT, PAYMENT_METHOD, PAYMENT_STATUS, valuesOf } = require('../core/constants/enums');

const paymentEventSchema = new mongoose.Schema(
  {
    type: { type: String, enum: valuesOf(PAYMENT_EVENT), required: true },
    amount: { type: Number, default: 0 },
    note: { type: String, maxlength: 300, default: '' },
    reference: { type: String, maxlength: 120, default: '' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    at: { type: Date, default: Date.now }
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: String, enum: ['manual', 'stripe'], default: 'manual' },
    method: { type: String, enum: valuesOf(PAYMENT_METHOD), required: true },
    amount: { type: Number, required: true, min: 0 },
    refundedAmount: { type: Number, default: 0, min: 0 },
    currency: { type: String, required: true },
    status: {
      type: String,
      enum: valuesOf(PAYMENT_STATUS),
      default: 'pending'
    },
    reference: { type: String, maxlength: 120, default: '' },
    providerReference: { type: String, maxlength: 120, default: '' },
    paidAt: { type: Date, default: null },
    events: { type: [paymentEventSchema], default: [] }
  },
  { timestamps: true }
);

paymentSchema.index({ businessId: 1, createdAt: -1 });
paymentSchema.index({ businessId: 1, status: 1 });
paymentSchema.index({ orderId: 1 }, { unique: true });

module.exports = defineModel('Payment', paymentSchema);
