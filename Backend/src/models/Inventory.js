const mongoose = require('mongoose');

/** Stock level of one product at one branch. available = onHand - reserved. */
const inventoryLevelSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', required: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    onHand: { type: Number, default: 0 },
    reserved: { type: Number, default: 0, min: 0 },
    lowStockThreshold: { type: Number, min: 0, default: null },
    lowStockAlertedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

inventoryLevelSchema.index({ businessId: 1, branchId: 1, productId: 1 }, { unique: true });
inventoryLevelSchema.index({ businessId: 1, productId: 1 });

const inventoryMovementSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', required: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    type: {
      type: String,
      enum: ['adjustment', 'restock', 'reservation', 'release', 'sale', 'return', 'initial'],
      required: true
    },
    /** Signed change applied to `field`. */
    quantity: { type: Number, required: true },
    field: { type: String, enum: ['onHand', 'reserved'], required: true },
    onHandAfter: { type: Number, default: null },
    reservedAfter: { type: Number, default: null },
    reason: { type: String, trim: true, maxlength: 300, default: '' },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

inventoryMovementSchema.index({ businessId: 1, createdAt: -1 });
inventoryMovementSchema.index({ businessId: 1, productId: 1, createdAt: -1 });

const InventoryLevel = mongoose.models.InventoryLevel || mongoose.model('InventoryLevel', inventoryLevelSchema);
const InventoryMovement =
  mongoose.models.InventoryMovement || mongoose.model('InventoryMovement', inventoryMovementSchema);

module.exports = { InventoryLevel, InventoryMovement };
