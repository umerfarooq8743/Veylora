const { toMinor, fromMinor } = require('../../core/utils/money');
const { COUPON_TYPE } = require('../../core/constants/enums');

/*
 * Pure pricing functions. No database access, so they are exhaustively unit-tested
 * (including mutation testing). All arithmetic is in integer minor units.
 */

/**
 * Resolves the unit price for a cart line from the CURRENT catalog record.
 * Returns { ok: false, reason } when the selection is invalid.
 */
function priceLine(product, { variantId = null, options = [], quantity }) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return { ok: false, reason: 'invalid_quantity' };

  let baseMinor = toMinor(product.price);
  let variant = null;
  const activeVariants = (product.variants || []).filter((item) => item.active !== false);
  if (activeVariants.length > 0) {
    variant = activeVariants.find((item) => String(item._id) === String(variantId));
    if (!variant) return { ok: false, reason: 'variant_required' };
    baseMinor = toMinor(variant.price);
  } else if (variantId) {
    return { ok: false, reason: 'invalid_variant' };
  }

  const selected = [];
  const groups = product.optionGroups || [];
  const chosenIds = new Set((options || []).map(String));
  const knownIds = new Set(groups.flatMap((group) => group.options.map((option) => String(option._id))));
  if ([...chosenIds].some((id) => !knownIds.has(id))) return { ok: false, reason: 'invalid_option' };

  for (const group of groups) {
    const picks = group.options.filter((option) => chosenIds.has(String(option._id)));
    if (group.required && picks.length === 0) return { ok: false, reason: 'option_required', group: group.name };
    if (picks.length > (group.maxSelect || 1)) return { ok: false, reason: 'too_many_options', group: group.name };
    picks.forEach((option) => selected.push({ group: group.name, name: option.name, priceDelta: option.priceDelta || 0 }));
  }

  const unitMinor = baseMinor + selected.reduce((sum, option) => sum + toMinor(option.priceDelta), 0);
  return {
    ok: true,
    unitPrice: fromMinor(unitMinor),
    lineTotal: fromMinor(unitMinor * quantity),
    unitMinor,
    lineMinor: unitMinor * quantity,
    variant,
    options: selected
  };
}

/**
 * Evaluates a coupon against a cart. Usage counters come from the caller.
 * Returns { valid, reason?, discountMinor }.
 */
function evaluateCoupon(coupon, { lines, subtotalMinor, customerId, now = new Date(), customerRedemptions = 0 }) {
  const fail = (reason) => ({ valid: false, reason, discountMinor: 0 });
  if (!coupon || !coupon.active) return fail('inactive');
  if (coupon.startsAt && new Date(coupon.startsAt) > now) return fail('not_started');
  if (coupon.expiresAt && new Date(coupon.expiresAt) <= now) return fail('expired');
  if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit) return fail('usage_limit_reached');
  if (customerRedemptions >= (coupon.perCustomerLimit || 1)) return fail('already_used');
  if (coupon.customerIds?.length && !coupon.customerIds.some((id) => String(id) === String(customerId))) return fail('not_eligible');
  if (subtotalMinor < toMinor(coupon.minimumOrderAmount || 0)) return fail('minimum_not_met');

  const restricted = coupon.productIds?.length > 0;
  const eligibleMinor = restricted
    ? lines.filter((line) => coupon.productIds.some((id) => String(id) === String(line.productId))).reduce((sum, line) => sum + line.lineMinor, 0)
    : subtotalMinor;
  if (eligibleMinor <= 0) return fail('no_eligible_items');

  let discountMinor;
  if (coupon.type === COUPON_TYPE.PERCENTAGE) {
    discountMinor = Math.floor((eligibleMinor * Math.min(coupon.value, 100)) / 100);
    if (coupon.maxDiscount) discountMinor = Math.min(discountMinor, toMinor(coupon.maxDiscount));
  } else {
    discountMinor = Math.min(toMinor(coupon.value), eligibleMinor);
  }
  return { valid: true, discountMinor: Math.max(0, discountMinor) };
}

/**
 * Computes order totals. Discount applies before tax; tax applies to the discounted
 * merchandise subtotal (not delivery). Inclusive tax is extracted, not added.
 */
function calculateTotals({ lines, discountMinor = 0, tax = { enabled: false, rate: 0, inclusive: false }, deliveryFeeMinor = 0, freeDeliveryThresholdMinor = 0 }) {
  const subtotalMinor = lines.reduce((sum, line) => sum + line.lineMinor, 0);
  const discount = Math.min(Math.max(0, discountMinor), subtotalMinor);
  const taxableMinor = subtotalMinor - discount;

  const deliveryMinor = freeDeliveryThresholdMinor > 0 && taxableMinor >= freeDeliveryThresholdMinor ? 0 : Math.max(0, deliveryFeeMinor);

  let taxMinor = 0;
  const rate = tax?.enabled ? Math.max(0, Math.min(Number(tax.rate) || 0, 100)) : 0;
  if (rate > 0) {
    taxMinor = tax.inclusive
      ? Math.round(taxableMinor - taxableMinor / (1 + rate / 100))
      : Math.round((taxableMinor * rate) / 100);
  }
  const totalMinor = taxableMinor + (tax?.inclusive ? 0 : taxMinor) + deliveryMinor;

  return {
    subtotal: fromMinor(subtotalMinor),
    discountTotal: fromMinor(discount),
    taxTotal: fromMinor(taxMinor),
    taxInclusive: Boolean(tax?.inclusive && rate > 0),
    taxRate: rate,
    deliveryFee: fromMinor(deliveryMinor),
    total: fromMinor(totalMinor),
    totalMinor
  };
}

/** True when `now` (in the business timezone) falls inside a product's availability window. */
function isWithinSchedule(availability, now = new Date(), timeZone = 'UTC') {
  if (!availability) return true;
  const { days, startTime, endTime } = availability;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday').value);
  const minutes = Number(parts.find((p) => p.type === 'hour').value) * 60 + Number(parts.find((p) => p.type === 'minute').value);
  if (Array.isArray(days) && days.length > 0 && !days.includes(weekday)) return false;
  if (startTime && endTime) {
    const toMinutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    const start = toMinutes(startTime);
    const end = toMinutes(endTime);
    return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
  }
  return true;
}

module.exports = { priceLine, evaluateCoupon, calculateTotals, isWithinSchedule };
