const mongoose = require('mongoose');
const { InventoryLevel, InventoryMovement, Product, Branch } = require('../../models');
const { errors } = require('../../core/http/errors');
const { resolveSettings } = require('../../core/settings/registry');
const { paginate, parseSort } = require('../../core/utils/pagination');
const { escapeRegex } = require('../../core/validation');
const bus = require('../../core/events/bus');
const audit = require('../audit/audit.service');

/*
 * Consistency strategy: every stock change is a single atomic conditional update
 * (`$inc` guarded by an `$expr` availability check). Multi-line orders reserve line by
 * line and compensate (roll back earlier lines) if a later line fails. This works on
 * standalone MongoDB, where multi-document transactions are unavailable.
 */

const oid = (value) => new mongoose.Types.ObjectId(String(value));

function aggregateLines(items) {
  const map = new Map();
  for (const item of items) {
    if (!item.trackInventory || !item.productId) continue;
    const key = String(item.productId);
    map.set(key, (map.get(key) || 0) + item.quantity);
  }
  return [...map.entries()].map(([productId, quantity]) => ({ productId, quantity }));
}

async function recordMovement(data) {
  await InventoryMovement.create(data);
}

async function checkLowStock(business, level) {
  const settings = resolveSettings(business).inventory;
  const threshold = level.lowStockThreshold ?? settings.defaultLowStockThreshold;
  const available = level.onHand - level.reserved;
  if (available <= threshold && !level.lowStockAlertedAt) {
    const claimed = await InventoryLevel.findOneAndUpdate(
      { _id: level._id, lowStockAlertedAt: null },
      { lowStockAlertedAt: new Date() },
      { returnDocument: 'after' }
    );
    if (claimed) {
      bus.emit('inventory.low', { businessId: business._id, levelId: level._id, productId: level.productId, branchId: level.branchId, available, threshold });
    }
  } else if (available > threshold && level.lowStockAlertedAt) {
    await InventoryLevel.updateOne({ _id: level._id }, { lowStockAlertedAt: null });
  }
}

async function stockSummary(businessId, productIds, branchScope = null) {
  if (!productIds.length) return new Map();
  const match = { businessId: oid(businessId), productId: { $in: productIds.map(oid) } };
  if (branchScope) match.branchId = { $in: branchScope.map(oid) };
  const rows = await InventoryLevel.aggregate([
    { $match: match },
    { $group: { _id: '$productId', onHand: { $sum: '$onHand' }, reserved: { $sum: '$reserved' } } }
  ]);
  return new Map(rows.map((row) => [String(row._id), { onHand: row.onHand, reserved: row.reserved, available: row.onHand - row.reserved }]));
}

/** Available quantity per product at one branch (for checkout validation and storefront). */
async function availabilityAt(businessId, branchId, productIds) {
  if (!productIds.length || !branchId) return new Map();
  const levels = await InventoryLevel.find({ businessId, branchId, productId: { $in: productIds } }).lean();
  return new Map(levels.map((level) => [String(level.productId), level.onHand - level.reserved]));
}

async function adjust(tenant, input, ctx) {
  const { productId, branchId, mode, quantity, lowStockThreshold, reason, type = 'adjustment' } = input;
  if (!tenant.canAccessBranch(branchId)) throw errors.notFound('Branch');
  const [product, branch] = await Promise.all([
    Product.findOne({ _id: productId, businessId: tenant.businessId, deletedAt: null }).lean(),
    Branch.findOne({ _id: branchId, businessId: tenant.businessId }).lean()
  ]);
  if (!product) throw errors.notFound('Product');
  if (!branch) throw errors.notFound('Branch');
  if (!product.trackInventory) throw errors.badRequest('Enable inventory tracking for this product first.');

  const settings = resolveSettings(tenant.business).inventory;
  const key = { businessId: tenant.businessId, branchId, productId };
  const existing = await InventoryLevel.findOne(key).lean();
  const before = existing ? { onHand: existing.onHand, reserved: existing.reserved, lowStockThreshold: existing.lowStockThreshold } : null;

  let level;
  if (mode === 'set') {
    if (quantity < (existing?.reserved || 0) && !settings.allowNegativeStock) {
      throw errors.conflict(`On-hand stock cannot be lower than the ${existing.reserved} units reserved by open orders.`, 'BELOW_RESERVED');
    }
    level = await InventoryLevel.findOneAndUpdate(
      key,
      { $set: { onHand: quantity, ...(lowStockThreshold !== undefined ? { lowStockThreshold } : {}) } },
      { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
    );
  } else {
    /** @type {import('../../types').MongoFilter} */
    const filter = { ...key };
    if (quantity < 0 && !settings.allowNegativeStock) {
      filter.$expr = { $gte: [{ $subtract: ['$onHand', '$reserved'] }, -quantity] };
    }
    level = await InventoryLevel.findOneAndUpdate(
      filter,
      { $inc: { onHand: quantity }, ...(lowStockThreshold !== undefined ? { $set: { lowStockThreshold } } : {}) },
      { returnDocument: 'after', upsert: quantity >= 0 || settings.allowNegativeStock, setDefaultsOnInsert: true }
    );
    if (!level) throw errors.conflict('Not enough available stock for this adjustment.', 'INSUFFICIENT_STOCK');
  }

  const delta = level.onHand - (before?.onHand || 0);
  if (delta !== 0 || mode === 'set') {
    await recordMovement({
      businessId: tenant.businessId,
      branchId,
      productId,
      type: mode === 'set' && type === 'adjustment' ? 'adjustment' : type === 'adjustment' && delta > 0 ? 'restock' : type,
      quantity: delta,
      field: 'onHand',
      onHandAfter: level.onHand,
      reservedAfter: level.reserved,
      reason,
      actorId: ctx.actorId
    });
  }
  await audit.record(ctx, {
    action: 'inventory.adjusted',
    resourceType: 'inventory',
    resourceId: level._id,
    branchId,
    before,
    after: { onHand: level.onHand, reserved: level.reserved, lowStockThreshold: level.lowStockThreshold },
    metadata: { productId, productName: product.name, mode, quantity, reason }
  });
  await checkLowStock(tenant.business, level);
  return level;
}

/**
 * Reserves stock for an order at placement. Throws 409 INSUFFICIENT_STOCK listing the
 * failing products; any partial reservation is rolled back first.
 */
async function reserveForOrder(business, branchId, items, orderId) {
  const lines = aggregateLines(items);
  if (!lines.length) return false;
  const { allowNegativeStock } = resolveSettings(business).inventory;
  const done = [];
  try {
    for (const line of lines) {
      const key = { businessId: business._id, branchId, productId: line.productId };
      const filter = allowNegativeStock ? key : { ...key, $expr: { $gte: [{ $subtract: ['$onHand', '$reserved'] }, line.quantity] } };
      const level = await InventoryLevel.findOneAndUpdate(filter, { $inc: { reserved: line.quantity } }, { returnDocument: 'after', upsert: allowNegativeStock });
      if (!level) {
        const product = items.find((item) => String(item.productId) === line.productId);
        throw errors.conflict(`${product?.name || 'An item'} does not have enough stock.`, 'INSUFFICIENT_STOCK', [
          { productId: line.productId, name: product?.name, requested: line.quantity }
        ]);
      }
      done.push({ line, level });
    }
  } catch (error) {
    await Promise.all(
      done.map(({ line }) =>
        InventoryLevel.updateOne({ businessId: business._id, branchId, productId: line.productId }, { $inc: { reserved: -line.quantity } })
      )
    );
    throw error;
  }
  await InventoryMovement.insertMany(
    done.map(({ line, level }) => ({
      businessId: business._id,
      branchId,
      productId: line.productId,
      type: 'reservation',
      quantity: line.quantity,
      field: 'reserved',
      onHandAfter: level.onHand,
      reservedAfter: level.reserved,
      orderId
    }))
  );
  await Promise.all(done.map(({ level }) => checkLowStock(business, level)));
  return true;
}

async function applyOrderTransition(business, order, { reservedDelta, onHandDelta, type, actorId }) {
  const lines = aggregateLines(order.items);
  for (const line of lines) {
    const level = await InventoryLevel.findOneAndUpdate(
      { businessId: business._id, branchId: order.branchId, productId: line.productId },
      { $inc: { reserved: reservedDelta * line.quantity, onHand: onHandDelta * line.quantity } },
      { returnDocument: 'after' }
    );
    if (!level) continue;
    if (level.reserved < 0) await InventoryLevel.updateOne({ _id: level._id }, { reserved: 0 });
    await recordMovement({
      businessId: business._id,
      branchId: order.branchId,
      productId: line.productId,
      type,
      quantity: (onHandDelta || reservedDelta) * line.quantity,
      field: onHandDelta ? 'onHand' : 'reserved',
      onHandAfter: level.onHand,
      reservedAfter: Math.max(0, level.reserved),
      orderId: order._id,
      actorId
    });
    await checkLowStock(business, level);
  }
}

/** Reserved → sold: deduct on-hand when the order is confirmed. */
const commitForOrder = (business, order, actorId) =>
  applyOrderTransition(business, order, { reservedDelta: -1, onHandDelta: -1, type: 'sale', actorId });

/** Cancel before commit: release the reservation. */
const releaseForOrder = (business, order, actorId) =>
  applyOrderTransition(business, order, { reservedDelta: -1, onHandDelta: 0, type: 'release', actorId });

/** Cancel after commit: return units to on-hand stock. */
const restoreForOrder = (business, order, actorId) =>
  applyOrderTransition(business, order, { reservedDelta: 0, onHandDelta: 1, type: 'return', actorId });

async function listLevels(tenant, { page, limit, q, sort, branchId, lowStock }) {
  const settings = resolveSettings(tenant.business).inventory;
  const match = { businessId: tenant.businessId, ...tenant.branchFilter() };
  if (branchId) {
    if (!tenant.canAccessBranch(branchId)) throw errors.notFound('Branch');
    match.branchId = oid(branchId);
  }
  const pipeline = [
    { $match: match },
    { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'product', pipeline: [{ $project: { name: 1, sku: 1, images: { $slice: ['$images', 1] }, deletedAt: 1, trackInventory: 1 } }] } },
    { $unwind: '$product' },
    { $match: { 'product.deletedAt': null, 'product.trackInventory': true } },
    { $lookup: { from: 'branches', localField: 'branchId', foreignField: '_id', as: 'branch', pipeline: [{ $project: { name: 1, code: 1 } }] } },
    { $unwind: '$branch' },
    {
      $addFields: {
        available: { $subtract: ['$onHand', '$reserved'] },
        threshold: { $ifNull: ['$lowStockThreshold', settings.defaultLowStockThreshold] }
      }
    },
    { $addFields: { isLow: { $lte: ['$available', '$threshold'] }, isOut: { $lte: ['$available', 0] } } }
  ];
  if (q) pipeline.push({ $match: { $or: [{ 'product.name': { $regex: escapeRegex(q), $options: 'i' } }, { 'product.sku': q }] } });
  if (lowStock) pipeline.push({ $match: { isLow: true } });

  const sortStage = parseSort(sort, ['available', 'onHand', 'updatedAt'], { available: 1 });
  const [result] = await InventoryLevel.aggregate([
    ...pipeline,
    { $facet: { items: [{ $sort: sortStage }, { $skip: (page - 1) * limit }, { $limit: limit }], total: [{ $count: 'count' }] } }
  ]);
  const total = result.total[0]?.count || 0;
  return { items: result.items, meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

async function listMovements(tenant, { page, limit, productId, branchId, type }) {
  const filter = { businessId: tenant.businessId, ...tenant.branchFilter() };
  if (productId) filter.productId = productId;
  if (branchId) filter.branchId = branchId;
  if (type) filter.type = type;
  return paginate(InventoryMovement, filter, {
    page,
    limit,
    sort: { createdAt: -1 },
    populate: [
      { path: 'productId', select: 'name sku' },
      { path: 'branchId', select: 'name code' },
      { path: 'actorId', select: 'name' }
    ]
  });
}

module.exports = {
  stockSummary,
  availabilityAt,
  adjust,
  reserveForOrder,
  commitForOrder,
  releaseForOrder,
  restoreForOrder,
  listLevels,
  listMovements,
  aggregateLines
};
