import { useState } from 'react';
import { ImageOff, Minus, Plus } from 'lucide-react';
import { assetUrl, colorFor, cx, formatMoney } from '../../utils/format';
import { MAX_QUANTITY } from '../../utils/cart';

/** Money formatter for a business (customer pages have no workspace context). */
export const moneyFor = (business) => (value) => formatMoney(value, business?.currency || 'PKR', business?.locale || 'en-PK');

export function QuantityStepper({ value, onChange, label, min = 0, max = MAX_QUANTITY }) {
  return (
    <div className="qty" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label="Decrease quantity"><Minus aria-hidden="true" /></button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label="Increase quantity"><Plus aria-hidden="true" /></button>
    </div>
  );
}

/** Product picture that falls back to a tinted placeholder when it is missing or broken. */
export function ProductImage({ src, name = '', alt = '', className }) {
  const [failed, setFailed] = useState(null);
  return (
    <span className={cx('product-image', className)} style={{ '--avatar-bg': colorFor(name) }}>
      {src && failed !== src
        ? <img src={assetUrl(src)} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(src)} />
        : <ImageOff aria-hidden="true" />}
    </span>
  );
}

/** Totals block used by the cart, checkout and customer order pages. */
export function PriceSummary({ pricing, money, coupon }) {
  if (!pricing) return null;
  return (
    <dl className="kv price-summary">
      <dt>Subtotal</dt><dd>{money(pricing.subtotal)}</dd>
      {pricing.discountTotal > 0 && <><dt>Discount{coupon?.code ? ` (${coupon.code})` : ''}</dt><dd className="price-summary__discount">−{money(pricing.discountTotal)}</dd></>}
      {pricing.deliveryFee > 0 && <><dt>Delivery</dt><dd>{money(pricing.deliveryFee)}</dd></>}
      {pricing.taxTotal > 0 && <><dt>Tax{pricing.taxInclusive ? ' (included)' : ''}</dt><dd>{money(pricing.taxTotal)}</dd></>}
      <dt className="price-summary__total">Total</dt><dd className="price-summary__total">{money(pricing.total)}</dd>
    </dl>
  );
}
