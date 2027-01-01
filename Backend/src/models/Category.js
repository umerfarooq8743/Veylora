const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');

const categorySchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 90 },
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);

categorySchema.index({ businessId: 1, slug: 1 }, { unique: true });
categorySchema.index({ businessId: 1, parentId: 1, sortOrder: 1 });

module.exports = defineModel('Category', categorySchema);
