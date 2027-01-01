const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { PRODUCT_STATUS, valuesOf } = require('../core/constants/enums');

const variantSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  sku: { type: String, trim: true, maxlength: 60, default: '' },
  price: { type: Number, required: true, min: 0 },
  active: { type: Boolean, default: true }
});

const optionSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  priceDelta: { type: Number, min: 0, default: 0 }
});

const optionGroupSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  required: { type: Boolean, default: false },
  maxSelect: { type: Number, min: 1, max: 20, default: 1 },
  options: { type: [optionSchema], default: [] }
});

const productSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 180 },
    description: { type: String, trim: true, maxlength: 4000, default: '' },
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    images: {
      type: [{ url: { type: String, maxlength: 500, required: true }, alt: { type: String, maxlength: 160, default: '' } }],
      default: []
    },
    price: { type: Number, required: true, min: 0 },
    compareAtPrice: { type: Number, min: 0, default: null },
    sku: { type: String, trim: true, maxlength: 60, default: '' },
    status: { type: String, enum: valuesOf(PRODUCT_STATUS), default: 'draft' },
    available: { type: Boolean, default: true },
    featured: { type: Boolean, default: false },
    tags: { type: [{ type: String, trim: true, lowercase: true, maxlength: 40 }], default: [] },
    /** Vertical-specific attributes defined by the business type (e.g. ingredients, brand). */
    attributes: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Values for business-defined custom fields (settings.advanced.customFields). */
    customFields: { type: mongoose.Schema.Types.Mixed, default: {} },
    variants: { type: [variantSchema], default: [] },
    optionGroups: { type: [optionGroupSchema], default: [] },
    availability: {
      days: { type: [{ type: Number, min: 0, max: 6 }], default: undefined },
      startTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: null },
      endTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: null }
    },
    trackInventory: { type: Boolean, default: false },
    rating: {
      average: { type: Number, min: 0, max: 5, default: 0 },
      count: { type: Number, min: 0, default: 0 }
    },
    soldCount: { type: Number, min: 0, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    legacyDishId: { type: mongoose.Schema.Types.ObjectId, default: null },
    deletedAt: { type: Date, default: null }
  },
  { timestamps: true, minimize: false }
);

productSchema.index({ businessId: 1, slug: 1 }, { unique: true });
productSchema.index({ businessId: 1, status: 1, deletedAt: 1, createdAt: -1 });
productSchema.index({ status: 1, available: 1, deletedAt: 1, featured: -1, createdAt: -1 });
productSchema.index({ businessId: 1, categoryId: 1 });
productSchema.index({ legacyDishId: 1 }, { sparse: true });
productSchema.index({ name: 'text', description: 'text', tags: 'text' });

module.exports = defineModel('Product', productSchema);
