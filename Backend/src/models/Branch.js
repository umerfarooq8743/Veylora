const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { BRANCH_STATUS, valuesOf } = require('../core/constants/enums');

const deliveryZoneSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  areas: { type: [{ type: String, trim: true, maxlength: 100 }], default: [] },
  fee: { type: Number, min: 0, default: 0 },
  minimumOrder: { type: Number, min: 0, default: 0 },
  estimatedMinutes: { type: Number, min: 0, default: 45 },
  active: { type: Boolean, default: true }
});

const branchSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, trim: true, uppercase: true, maxlength: 12, required: true },
    phone: { type: String, trim: true, maxlength: 20, default: '' },
    address: {
      line1: { type: String, trim: true, maxlength: 200, default: '' },
      city: { type: String, trim: true, maxlength: 100, default: '' },
      postalCode: { type: String, trim: true, maxlength: 20, default: '' }
    },
    isDefault: { type: Boolean, default: false },
    status: { type: String, enum: valuesOf(BRANCH_STATUS), default: 'active' },
    deliveryZones: { type: [deliveryZoneSchema], default: [] }
  },
  { timestamps: true }
);

branchSchema.index({ businessId: 1, code: 1 }, { unique: true });

module.exports = defineModel('Branch', branchSchema);
