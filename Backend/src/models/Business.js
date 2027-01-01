const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { BUSINESS_TYPE_KEYS, ALL_MODULES } = require('../core/config/businessTypes');
const { BUSINESS_STATUS, valuesOf } = require('../core/constants/enums');

const businessSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 80 },
    type: { type: String, enum: BUSINESS_TYPE_KEYS, required: true, default: 'home_chef' },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    logoUrl: { type: String, trim: true, maxlength: 500, default: '' },
    coverUrl: { type: String, trim: true, maxlength: 500, default: '' },
    contact: {
      email: { type: String, trim: true, lowercase: true, maxlength: 254, default: '' },
      phone: { type: String, trim: true, maxlength: 20, default: '' },
      website: { type: String, trim: true, maxlength: 300, default: '' }
    },
    address: {
      line1: { type: String, trim: true, maxlength: 200, default: '' },
      city: { type: String, trim: true, maxlength: 100, default: '' },
      state: { type: String, trim: true, maxlength: 100, default: '' },
      country: { type: String, trim: true, maxlength: 100, default: '' },
      postalCode: { type: String, trim: true, maxlength: 20, default: '' }
    },
    currency: { type: String, uppercase: true, match: /^[A-Z]{3}$/, default: 'PKR' },
    timezone: { type: String, default: 'Asia/Karachi', maxlength: 64 },
    locale: { type: String, default: 'en-PK', maxlength: 16 },
    tax: {
      enabled: { type: Boolean, default: false },
      label: { type: String, trim: true, maxlength: 30, default: 'Tax' },
      rate: { type: Number, min: 0, max: 100, default: 0 },
      inclusive: { type: Boolean, default: false },
      registrationNumber: { type: String, trim: true, maxlength: 60, default: '' }
    },
    status: { type: String, enum: valuesOf(BUSINESS_STATUS), default: 'active', index: true },
    statusReason: { type: String, maxlength: 300, default: '' },
    modules: {
      type: [{ type: String, enum: ALL_MODULES }],
      default: undefined
    },
    settings: { type: mongoose.Schema.Types.Mixed, default: {} },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    legacyChefId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: { sparse: true } },
    deletedAt: { type: Date, default: null }
  },
  { timestamps: true, minimize: false }
);

businessSchema.index({ name: 'text', description: 'text' });

module.exports = defineModel('Business', businessSchema);
