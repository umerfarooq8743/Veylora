/**
 * Cart rules shared by the product dialog, "Order again", the cart and checkout.
 * @typedef {import('../types/models').Cart} Cart
 * @typedef {import('../types/models').CartLine} CartLine
 * @typedef {import('../types/models').Product} Product
 */

export const MAX_QUANTITY = 999;
/** @type {Cart} */
export const EMPTY_CART = { business: null, items: [] };

/** @param {number} quantity */
const clampQuantity = (quantity) => Math.min(MAX_QUANTITY, quantity);

/** The same product with other options is another line. */
export const lineKey = (/** @type {Partial<CartLine>} */ item) => [item.productId, item.variantId || '', [...(item.options || [])].sort().join('.')].join(':');

/** @param {Product} product */
export const activeVariants = (product) => (product.variants || []).filter((variant) => variant.active !== false);

/** Lowest price a customer can pay; the base price when no variant is for sale. @param {Product} product */
export function startingPrice(product) {
  const variants = activeVariants(product);
  return variants.length ? Math.min(...variants.map((variant) => variant.price)) : product.price;
}

/** @param {Product} product @param {string[]} optionIds */
export const selectedOptions = (product, optionIds) => (product.optionGroups || []).flatMap((group) => group.options.filter((option) => optionIds.includes(option._id)));

/** @param {Product} product @param {string | null | undefined} variantId @param {string[]} optionIds */
export function unitPrice(product, variantId, optionIds = []) {
  const variant = activeVariants(product).find((item) => item._id === variantId);
  return selectedOptions(product, optionIds).reduce((sum, option) => sum + (option.priceDelta || 0), variant ? variant.price : product.price);
}

/** The business fields the cart keeps. @param {Product} product */
export function cartBusiness(product) {
  const { _id, name, slug, currency, locale } = /** @type {import('../types/models').BusinessRef} */ (product.businessId);
  return { _id, name, slug, currency, locale };
}

/**
 * @param {Product} product
 * @param {{ variantId?: string | null, options?: string[], quantity?: number }} [choice]
 * @returns {Omit<CartLine, 'key'>}
 */
export function cartLine(product, { variantId = null, options = [], quantity = 1 } = {}) {
  const variant = activeVariants(product).find((item) => item._id === variantId);
  const chosen = selectedOptions(product, options);
  return {
    productId: product._id,
    name: product.name,
    imageUrl: product.images?.[0]?.url || '',
    variantId: variant?._id || null,
    variantName: variant?.name || '',
    options: chosen.map((option) => option._id),
    optionLabels: chosen.map((option) => option.name),
    quantity,
    priceHint: unitPrice(product, variantId, options)
  };
}

/** Adds a line; a different business starts a new cart because an order has one seller. */
export function addLine(/** @type {Cart} */ cart, /** @type {Cart['business']} */ business, /** @type {Omit<CartLine, 'key'>} */ item) {
  const base = cart.business && cart.business._id === business?._id ? cart : { business, items: [] };
  const key = lineKey(item);
  const quantity = item.quantity || 1;
  const exists = base.items.some((line) => line.key === key);
  const items = exists
    ? base.items.map((line) => (line.key === key ? { ...line, quantity: clampQuantity(line.quantity + quantity) } : line))
    : [...base.items, { ...item, key, quantity: clampQuantity(quantity) }];
  return { business: base.business, items };
}

/** Zero or less removes the line. @param {Cart} cart @param {string} key @param {number} quantity */
export function setLineQuantity(cart, key, quantity) {
  return {
    ...cart,
    items: quantity <= 0 ? cart.items.filter((line) => line.key !== key) : cart.items.map((line) => (line.key === key ? { ...line, quantity: clampQuantity(quantity) } : line))
  };
}

/** Lines as the quote and checkout endpoints expect them. @param {CartLine[]} items */
export const toRequestItems = (items) => items.map((line) => ({ productId: line.productId, variantId: line.variantId || null, options: line.options || [], quantity: line.quantity }));

/**
 * Finds a past order line in today's catalog. Returns null when it can't be bought any
 * more; options that disappeared are dropped and the price is quoted again at checkout.
 * @param {Product} product
 * @param {import('../types/models').OrderItem} item
 */
export function matchOrderItem(product, item) {
  if (!product.available) return null;
  const variants = activeVariants(product);
  const variant = variants.find((candidate) => candidate._id === item.variantId) || variants.find((candidate) => candidate.name === item.variantName);
  if (variants.length && !variant) return null;
  const options = (item.options || [])
    .map((chosen) => product.optionGroups?.find((group) => group.name === chosen.group)?.options.find((option) => option.name === chosen.name)?._id)
    .filter((id) => id !== undefined);
  return cartLine(product, { variantId: variant?._id, options, quantity: item.quantity });
}

/**
 * Remembers one idempotency key per distinct checkout. Retrying the same order reuses the
 * key, so it can't be placed twice; changing anything in the order gets a fresh key.
 * @param {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} storage
 * @param {() => string} createKey
 */
export function checkoutKeys(storage, createKey) {
  const NAME = 'veylora.checkout.attempt';
  return {
    /** @param {unknown} order */
    for(order) {
      const fingerprint = JSON.stringify(order);
      try {
        const saved = JSON.parse(storage.getItem(NAME) || 'null');
        if (saved?.fingerprint === fingerprint) return saved.key;
      } catch {
        // Unreadable value: fall through and replace it.
      }
      const key = createKey();
      storage.setItem(NAME, JSON.stringify({ fingerprint, key }));
      return key;
    },
    clear: () => storage.removeItem(NAME)
  };
}
