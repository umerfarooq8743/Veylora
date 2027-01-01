const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { FULFILLMENT_TYPE, INVENTORY_STATE, PAYMENT_METHOD, PAYMENT_STATUS, valuesOf } = require('../core/constants/enums');

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    variantId: { type: mongoose.Schema.Types.ObjectId, default: null },
    // Snapshots: what the customer actually bought, immune to later catalog edits.
    name: { type: String, required: true, maxlength: 200 },
    variantName: { type: String, maxlength: 80, default: '' },
    sku: { type: String, maxlength: 60, default: '' },
    imageUrl: { type: String, maxlength: 500, default: '' },
    options: { type: [{ group: String, name: String, priceDelta: Number, _id: false }], default: [] },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1, max: 999 },
    lineTotal: { type: Number, required: true, min: 0 },
    trackInventory: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { _id: true }
);

const statusEventSchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, maxlength: 500, default: '' }
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
    orderNumber: { type: String, required: true },
    sequence: { type: Number, required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    customer: {
      name: { type: String, maxlength: 120, default: '' },
      email: { type: String, maxlength: 254, default: '' },
      phone: { type: String, maxlength: 20, default: '' }
    },
    items: { type: [orderItemSchema], validate: [(items) => items.length > 0, 'Order needs at least one item'] },
    pricing: {
      currency: { type: String, default: 'PKR' },
      subtotal: { type: Number, required: true, min: 0 },
      discountTotal: { type: Number, default: 0, min: 0 },
      taxTotal: { type: Number, default: 0, min: 0 },
      taxInclusive: { type: Boolean, default: false },
      taxRate: { type: Number, default: 0 },
      deliveryFee: { type: Number, default: 0, min: 0 },
      total: { type: Number, required: true, min: 0 }
    },
    coupon: {
      couponId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', default: null },
      code: { type: String, default: null }
    },
    fulfillment: {
      type: { type: String, enum: valuesOf(FULFILLMENT_TYPE), default: 'delivery' },
      address: {
        line1: { type: String, maxlength: 300, default: '' },
        area: { type: String, maxlength: 100, default: '' },
        city: { type: String, maxlength: 100, default: '' }
      },
      zoneName: { type: String, default: '' },
      estimatedReadyAt: { type: Date, default: null },
      assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      assignedAt: { type: Date, default: null },
      deliveredAt: { type: Date, default: null }
    },
    payment: {
      method: { type: String, enum: valuesOf(PAYMENT_METHOD), default: 'cod' },
      status: { type: String, enum: valuesOf(PAYMENT_STATUS), default: 'pending' }
    },
    status: { type: String, required: true, default: 'pending' },
    statusHistory: { type: [statusEventSchema], default: [] },
    notes: { type: String, maxlength: 1000, default: '' },
    internalNotes: { type: String, maxlength: 2000, default: '' },
    cancelReason: { type: String, maxlength: 500, default: '' },
    inventoryState: { type: String, enum: valuesOf(INVENTORY_STATE), default: 'none' },
    loyaltyPointsAwarded: { type: Number, default: 0 },
    idempotencyKey: { type: String, maxlength: 80, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    legacyOrderId: { type: mongoose.Schema.Types.ObjectId, default: null }
  },
  { timestamps: true }
);

// Partial so un-migrated HomeChef orders (no businessId/sequence) never block the index build.
orderSchema.index({ businessId: 1, sequence: 1 }, { unique: true, partialFilterExpression: { businessId: { $type: 'objectId' }, sequence: { $type: 'number' } } });
orderSchema.index({ businessId: 1, createdAt: -1 });
orderSchema.index({ businessId: 1, status: 1, createdAt: -1 });
orderSchema.index({ businessId: 1, customerId: 1, createdAt: -1 });
orderSchema.index({ businessId: 1, 'fulfillment.assignedTo': 1, status: 1 });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index(
  { customerId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

module.exports = defineModel('Order', orderSchema);
