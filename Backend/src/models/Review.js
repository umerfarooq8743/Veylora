const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');

/**
 * Customer feedback. `type: review` rates a product (one per customer per product);
 * `type: report` is a private complaint about a business (HomeChef "Report chef").
 */
const reviewSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    type: { type: String, enum: ['review', 'report'], required: true },
    rating: { type: Number, min: 1, max: 5, default: null },
    comment: { type: String, trim: true, maxlength: 2000, default: '' },
    status: { type: String, enum: ['visible', 'hidden'], default: 'visible' },
    response: {
      text: { type: String, trim: true, maxlength: 1000, default: '' },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      at: { type: Date, default: null }
    },
    legacyFeedbackId: { type: mongoose.Schema.Types.ObjectId, default: null }
  },
  { timestamps: true }
);

reviewSchema.index(
  { productId: 1, customerId: 1 },
  { unique: true, partialFilterExpression: { type: 'review' } }
);
reviewSchema.index({ businessId: 1, type: 1, createdAt: -1 });

module.exports = defineModel('Review', reviewSchema);
