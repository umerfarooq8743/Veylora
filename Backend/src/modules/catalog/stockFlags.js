const { Branch, InventoryLevel } = require('../../models');

const businessIdOf = (product) => product.businessId?._id || product.businessId;

/**
 * Adds the public `inStock` flag to lean products (never exact counts). Tracked products
 * use the business's default branch, which is where storefront orders are placed.
 * Shared by the storefront list, product details and saved items so they always agree.
 */
async function withStockFlags(products) {
  const tracked = products.filter((product) => product.trackInventory);
  const available = new Map();
  if (tracked.length) {
    const defaults = await Branch.find({ businessId: { $in: tracked.map(businessIdOf) }, isDefault: true }).select('_id').lean();
    const levels = await InventoryLevel.find({
      productId: { $in: tracked.map((product) => product._id) },
      branchId: { $in: defaults.map((branch) => branch._id) }
    }).lean();
    levels.forEach((level) => available.set(String(level.productId), level.onHand - level.reserved));
  }
  return products.map((product) => ({ ...product, inStock: !product.trackInventory || (available.get(String(product._id)) ?? 0) > 0 }));
}

module.exports = { withStockFlags };
