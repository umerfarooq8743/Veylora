const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { CUSTOMER_STATUS, valuesOf } = require('../core/constants/enums');

/** Per-business CRM record. Stats are maintained by the order service. */
const customerProfileSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, maxlength: 120, default: '' },
    email: { type: String, maxlength: 254, default: '' },
    phone: { type: String, maxlength: 20, default: '' },
    status: { type: String, enum: valuesOf(CUSTOMER_STATUS), default: 'active' },
    tags: { type: [{ type: String, trim: true, lowercase: true, maxlength: 40 }], default: [] },
    notes: {
      type: [
        {
          text: { type: String, trim: true, maxlength: 1000, required: true },
          by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          at: { type: Date, default: Date.now }
        }
      ],
      default: []
    },
    orderCount: { type: Number, default: 0, min: 0 },
    totalSpent: { type: Number, default: 0, min: 0 },
    loyaltyPoints: { type: Number, default: 0, min: 0 },
    firstOrderAt: { type: Date, default: null },
    lastOrderAt: { type: Date, default: null }
  },
  { timestamps: true }
);

customerProfileSchema.index({ businessId: 1, customerId: 1 }, { unique: true });
customerProfileSchema.index({ businessId: 1, totalSpent: -1 });
customerProfileSchema.index({ businessId: 1, lastOrderAt: -1 });
customerProfileSchema.index({ businessId: 1, firstOrderAt: 1 });

module.exports = defineModel('CustomerProfile', customerProfileSchema);
