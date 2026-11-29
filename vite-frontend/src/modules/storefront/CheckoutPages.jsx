import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Bike, CheckCircle2, ClipboardList, ImageOff, MapPin, RotateCcw, ShoppingBag, ShoppingCart, Store, TicketPercent, Trash2, Star, XCircle } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../app/providers/AuthProvider';
import { useCart } from '../../app/providers/CartProvider';
import { useToast, useConfirm } from '../../app/providers/FeedbackProvider';
import { useDebounced, useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Field, Input, Segmented, Select, Textarea } from '../../components/ui/Field';
import { Alert, Badge, Card, EmptyState, ErrorState, PageHeader, Pagination, Skeleton } from '../../components/ui/Display';
import { Dialog } from '../../components/ui/Dialog';
import { assetUrl, formatDateTime, formatMoney, uuid } from '../../utils/format';
import { orderStatusMeta, PAYMENT_METHOD, PAYMENT_STATUS } from '../../constants/status';
import { OrderProgress } from '../../components/feedback/OrderProgress';

function useMoney(business) {
  return (value) => formatMoney(value, business?.currency || 'PKR', business?.locale || 'en-PK');
}

function Quantity({ value, onChange, label }) {
  return (
    <div className="qty" role="group" aria-label={`Quantity for ${label}`}>
      <button type="button" onClick={() => onChange(value - 1)} aria-label="Decrease quantity">−</button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= 999} aria-label="Increase quantity">+</button>
    </div>
  );
}

function Summary({ pricing, money, coupon }) {
  if (!pricing) return null;
  return (
    <dl className="kv">
      <dt>Subtotal</dt><dd className="tabular">{money(pricing.subtotal)}</dd>
      {pricing.discountTotal > 0 && <><dt>Discount{coupon?.code ? ` (${coupon.code})` : ''}</dt><dd className="tabular" style={{ color: 'var(--success)' }}>−{money(pricing.discountTotal)}</dd></>}
      {pricing.deliveryFee > 0 && <><dt>Delivery</dt><dd className="tabular">{money(pricing.deliveryFee)}</dd></>}
      {pricing.taxTotal > 0 && <><dt>Tax {pricing.taxInclusive ? '(included)' : ''}</dt><dd className="tabular">{money(pricing.taxTotal)}</dd></>}
      <dt style={{ fontWeight: 650, color: 'var(--text)', fontSize: 'var(--text-md)' }}>Total</dt>
      <dd className="tabular" style={{ fontSize: 'var(--text-md)', fontWeight: 700 }}>{money(pricing.total)}</dd>
    </dl>
  );
}

/** Fetches an authoritative quote for the current cart (debounced). */
function useQuote(enabled, body) {
  const key = JSON.stringify(body);
  const debouncedKey = useDebounced(key, 250);
  return useQuery((signal) => api.post('/me/cart/quote', JSON.parse(debouncedKey), { signal }), [debouncedKey], { enabled: enabled && body.items.length > 0 });
}

export function CartPage() {
  const cart = useCart();
  const { isAuthenticated } = useAuth();
  const confirm = useConfirm();
  const money = useMoney(cart.business);
  const quote = useQuote(isAuthenticated && Boolean(cart.business), { businessId: cart.business?._id, items: cart.toRequest(), fulfillment: { type: 'pickup' } });
  const unavailable = new Map((quote.data?.unavailable || []).map((item) => [item.index, item]));
  const estimated = cart.items.reduce((sum, item) => sum + (item.priceHint || 0) * item.quantity, 0);

  if (!cart.items.length) {
    return <EmptyState icon={ShoppingCart} title="Your cart is empty" description="Browse businesses and add something you'd like to order." action={<Button variant="primary" to="/">Start shopping</Button>} />;
  }

  return (
    <div className="stack">
      <PageHeader title="Your cart" description={<>Ordering from <Link to={`/store/${cart.business.slug}`} style={{ fontWeight: 600 }}>{cart.business.name}</Link></>} />
      <div className="split">
        <Card padded={false} title={`${cart.count} item${cart.count === 1 ? '' : 's'}`} actions={<Button size="sm" variant="ghost" icon={Trash2} onClick={async () => (await confirm({ title: 'Clear cart?', confirmLabel: 'Clear', tone: 'danger' })) && cart.clear()}>Clear</Button>}>
          <ul className="list-plain">
            {cart.items.map((item, index) => {
              const line = quote.data?.lines?.find((entry) => entry.productId === item.productId && (entry.variantId || null) === (item.variantId || null));
              const problem = unavailable.get(index);
              return (
                <li key={item.key} className="data-card" style={{ display: 'flex' }}>
                  <div style={{ width: 64, height: 64, borderRadius: 'var(--radius-md)', overflow: 'hidden', background: 'var(--surface-2)', flexShrink: 0, display: 'grid', placeItems: 'center' }}>
                    {item.imageUrl ? <img src={assetUrl(item.imageUrl)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <ImageOff size={20} className="subtle" />}
                  </div>
                  <div className="data-card__body">
                    <div className="data-card__title"><span>{item.name}</span><strong className="tabular">{money((line?.unitPrice ?? item.priceHint) * item.quantity)}</strong></div>
                    {(item.variantName || item.optionLabels?.length > 0) && <span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{[item.variantName, ...(item.optionLabels || [])].filter(Boolean).join(' · ')}</span>}
                    {problem && <Badge tone="danger"><AlertTriangle />{problem.message}</Badge>}
                    {line && item.priceHint && line.unitPrice !== item.priceHint && <Badge tone="warning">Price updated to {money(line.unitPrice)}</Badge>}
                    <div className="row row--between">
                      <Quantity value={item.quantity} label={item.name} onChange={(quantity) => cart.setQuantity(item.key, quantity)} />
                      <Button size="sm" variant="ghost" icon={Trash2} onClick={() => cart.remove(item.key)} aria-label={`Remove ${item.name}`}>Remove</Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card title="Summary">
          <div className="stack">
            {isAuthenticated ? (
              quote.error ? <Alert tone="danger">{quote.error.message}</Alert> : quote.data ? <Summary pricing={{ ...quote.data.pricing, deliveryFee: 0 }} money={money} /> : <Skeleton height={80} />
            ) : (
              <>
                <dl className="kv"><dt>Estimated subtotal</dt><dd className="tabular">{money(estimated)}</dd></dl>
                <p className="subtle" style={{ fontSize: 'var(--text-xs)' }}>Final prices, delivery and tax are confirmed by the business at checkout.</p>
              </>
            )}
            {quote.data?.issues?.filter((issue) => issue.code !== 'zone_required').map((issue) => <Alert key={issue.code} tone="warning">{issue.message}</Alert>)}
            {isAuthenticated ? (
              <Button variant="primary" size="lg" block to="/checkout" disabled={unavailable.size > 0}>Continue to checkout</Button>
            ) : (
              <Button variant="primary" size="lg" block to="/login?next=/checkout">Sign in to check out</Button>
            )}
            {unavailable.size > 0 && <p className="subtle" style={{ fontSize: 'var(--text-xs)' }}>Remove unavailable items to continue.</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}

const CHECKOUT_KEY = 'veylora.checkout.idempotency';

export function CheckoutPage() {
  const cart = useCart();
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const money = useMoney(cart.business);
  const defaultAddress = user.addresses?.find((address) => address.isDefault) || user.addresses?.[0];
  const [fulfillment, setFulfillment] = useState('delivery');
  const [zoneId, setZoneId] = useState('');
  const [addressId, setAddressId] = useState(defaultAddress?._id || 'new');
  const [address, setAddress] = useState({ line1: '', area: '', city: '' });
  const [saveAddress, setSaveAddress] = useState(true);
  const [phone, setPhone] = useState(user.phone || defaultAddress?.phone || '');
  const [notes, setNotes] = useState('');
  const [couponDraft, setCouponDraft] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [placing, setPlacing] = useState(false);
  const [problem, setProblem] = useState(null);

  const quote = useQuote(Boolean(cart.business), {
    businessId: cart.business?._id,
    items: cart.toRequest(),
    couponCode: couponCode || undefined,
    fulfillment: { type: fulfillment, zoneId: zoneId || undefined }
  });
  const q = quote.data;

  useEffect(() => {
    if (!q) return;
    if (!q.fulfillment.allowDelivery && fulfillment === 'delivery') setFulfillment('pickup');
    if (!q.fulfillment.allowPickup && fulfillment === 'pickup') setFulfillment('delivery');
    if (!paymentMethod && q.paymentMethods.length) setPaymentMethod(q.paymentMethods[0]);
  }, [q, fulfillment, paymentMethod]);

  const selectedAddress = useMemo(() => (addressId === 'new' ? address : user.addresses?.find((item) => item._id === addressId)), [addressId, address, user.addresses]);

  if (!cart.items.length) return <EmptyState icon={ShoppingCart} title="Your cart is empty" action={<Button variant="primary" to="/">Start shopping</Button>} />;

  const place = async () => {
    setProblem(null);
    if (fulfillment === 'delivery' && !selectedAddress?.line1?.trim()) return setProblem({ message: 'Enter a delivery address.' });
    if (q?.requirePhone && !phone.trim()) return setProblem({ message: 'Enter a phone number so the business can reach you.' });
    // One idempotency key per checkout attempt: retries after a network error never double-order.
    let key = sessionStorage.getItem(CHECKOUT_KEY);
    if (!key) {
      key = uuid();
      sessionStorage.setItem(CHECKOUT_KEY, key);
    }
    setPlacing(true);
    try {
      if (fulfillment === 'delivery' && addressId === 'new' && saveAddress) {
        await api.post('/me/addresses', { label: 'Home', line1: address.line1, area: address.area, city: address.city, phone, isDefault: !user.addresses?.length }).catch(() => null);
        refresh();
      }
      // The checkout response carries meta (replayed), so the client returns { data, meta }.
      const { data: order } = await api.post('/me/checkout', {
        businessId: cart.business._id,
        items: cart.toRequest(),
        couponCode: couponCode || undefined,
        paymentMethod,
        notes,
        idempotencyKey: key,
        fulfillment: {
          type: fulfillment,
          zoneId: zoneId || undefined,
          phone,
          address: fulfillment === 'delivery' ? { line1: selectedAddress.line1, area: selectedAddress.area || '', city: selectedAddress.city || '' } : undefined
        }
      });
      sessionStorage.removeItem(CHECKOUT_KEY);
      cart.clear();
      navigate(`/orders/${order._id}?placed=1`, { replace: true });
    } catch (error) {
      if (error.code === 'CHECKOUT_INVALID') {
        sessionStorage.removeItem(CHECKOUT_KEY);
        setProblem({ message: 'Your cart changed. Review the items below.', details: error.details });
        quote.reload();
      } else if (error.status && error.status < 500) {
        sessionStorage.removeItem(CHECKOUT_KEY);
        setProblem(error);
      } else {
        // Network/server error: keep the key so a retry is safely de-duplicated.
        setProblem({ message: `${error.message} You can safely try again — you won't be charged twice.` });
      }
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className="stack">
      <PageHeader title="Checkout" breadcrumbs={[{ label: 'Cart', to: '/cart' }, { label: 'Checkout' }]} description={`Ordering from ${cart.business.name}`} />
      {problem && (
        <Alert tone="danger" title={problem.message}>
          {problem.details?.unavailable?.map((item) => <div key={item.index}>{item.name || 'An item'}: {item.message}</div>)}
          {problem.details?.issues?.map((issue) => <div key={issue.code}>{issue.message}</div>)}
          {problem.details?.coupon && !problem.details.coupon.valid && <div>{problem.details.coupon.message}</div>}
        </Alert>
      )}
      <div className="split">
        <div className="stack">
          <Card title="Fulfillment">
            <div className="stack">
              {q && (q.fulfillment.allowDelivery && q.fulfillment.allowPickup) && (
                <Segmented label="Fulfillment method" value={fulfillment} onChange={setFulfillment} options={[{ value: 'delivery', label: 'Delivery', icon: Bike }, { value: 'pickup', label: 'Pickup', icon: Store }]} />
              )}
              {fulfillment === 'delivery' ? (
                <>
                  {q?.fulfillment.zones?.length > 0 && (
                    <Field label="Delivery area" required>
                      <Select value={zoneId} onChange={(event) => setZoneId(event.target.value)} placeholder="Choose your area">
                        {q.fulfillment.zones.map((zone) => <option key={zone._id} value={zone._id}>{zone.name} · {money(zone.fee)}{zone.minimumOrder ? ` · min ${money(zone.minimumOrder)}` : ''}</option>)}
                      </Select>
                    </Field>
                  )}
                  {user.addresses?.length > 0 && (
                    <div className="stack stack--sm" role="radiogroup" aria-label="Delivery address">
                      {user.addresses.map((item) => (
                        <label key={item._id} className="card card--interactive" style={{ padding: 'var(--space-3) var(--space-4)', display: 'flex', gap: 12, alignItems: 'flex-start', cursor: 'pointer', borderColor: addressId === item._id ? 'var(--brand)' : undefined }}>
                          <input type="radio" name="address" checked={addressId === item._id} onChange={() => setAddressId(item._id)} style={{ marginTop: 4, accentColor: 'var(--brand)' }} />
                          <span><strong style={{ fontSize: 'var(--text-sm)' }}>{item.label}</strong><br /><span className="muted" style={{ fontSize: 'var(--text-sm)' }}>{[item.line1, item.area, item.city].filter(Boolean).join(', ')}</span></span>
                        </label>
                      ))}
                      <label className="check"><input type="radio" name="address" checked={addressId === 'new'} onChange={() => setAddressId('new')} /> Use a new address</label>
                    </div>
                  )}
                  {addressId === 'new' && (
                    <div className="form-grid">
                      <Field label="Street address" className="span-2" required><Input icon={MapPin} value={address.line1} onChange={(event) => setAddress({ ...address, line1: event.target.value })} autoComplete="street-address" /></Field>
                      <Field label="Area"><Input value={address.area} onChange={(event) => setAddress({ ...address, area: event.target.value })} /></Field>
                      <Field label="City"><Input value={address.city} onChange={(event) => setAddress({ ...address, city: event.target.value })} autoComplete="address-level2" /></Field>
                      <label className="check span-2"><input type="checkbox" checked={saveAddress} onChange={(event) => setSaveAddress(event.target.checked)} /> Save this address</label>
                    </div>
                  )}
                </>
              ) : (
                <Alert tone="info" icon={Store}>Pick up from {q?.branch?.name || cart.business.name}. You'll be notified when your order is ready.</Alert>
              )}
              <Field label="Phone number" required={q?.requirePhone} hint="The business uses this to contact you about the order.">
                <Input type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+92 300 1234567" />
              </Field>
              {q?.allowOrderNotes && <Field label="Notes for the business"><Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} placeholder="Allergies, gate code, preferred time…" /></Field>}
            </div>
          </Card>
          <Card title="Payment">
            {q?.paymentMethods?.length ? (
              <div className="stack stack--sm" role="radiogroup" aria-label="Payment method">
                {q.paymentMethods.map((method) => (
                  <label key={method} className="card card--interactive" style={{ padding: 'var(--space-3) var(--space-4)', display: 'flex', gap: 12, alignItems: 'center', cursor: 'pointer', borderColor: paymentMethod === method ? 'var(--brand)' : undefined }}>
                    <input type="radio" name="payment" checked={paymentMethod === method} onChange={() => setPaymentMethod(method)} style={{ accentColor: 'var(--brand)' }} />
                    <strong style={{ fontSize: 'var(--text-sm)' }}>{PAYMENT_METHOD[method]}</strong>
                  </label>
                ))}
              </div>
            ) : q ? <Alert tone="warning">This business has no payment methods available right now.</Alert> : <Skeleton height={48} />}
          </Card>
        </div>
        <div className="stack" style={{ position: 'sticky', top: 80 }}>
          <Card title="Order summary">
            <div className="stack">
              {quote.error && <ErrorState error={quote.error} onRetry={quote.reload} />}
              {q ? (
                <>
                  <ul className="list-plain stack stack--sm">
                    {q.lines.map((line, index) => (
                      <li key={`${line.productId}-${index}`} className="row row--between row--nowrap" style={{ fontSize: 'var(--text-sm)' }}>
                        <span className="truncate">{line.quantity} × {line.name}{line.variantName ? ` (${line.variantName})` : ''}</span>
                        <span className="tabular">{money(line.lineTotal)}</span>
                      </li>
                    ))}
                  </ul>
                  {q.unavailable.map((item) => <Alert key={item.index} tone="danger">{item.name || 'An item'}: {item.message} <Link to="/cart">Edit cart</Link></Alert>)}
                  <hr className="divider" style={{ margin: 0 }} />
                  <form className="row row--nowrap" onSubmit={(event) => { event.preventDefault(); setCouponCode(couponDraft.trim()); }}>
                    <Input icon={TicketPercent} value={couponDraft} onChange={(event) => setCouponDraft(event.target.value.toUpperCase())} placeholder="Coupon code" aria-label="Coupon code" />
                    <Button type="submit" disabled={!couponDraft.trim()}>Apply</Button>
                  </form>
                  {q.coupon && <Alert tone={q.coupon.valid ? 'success' : 'warning'} icon={q.coupon.valid ? CheckCircle2 : XCircle}>{q.coupon.message}{!q.coupon.valid && <> <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setCouponCode(''); setCouponDraft(''); }}>Remove</button></>}</Alert>}
                  <Summary pricing={q.pricing} money={money} coupon={q.coupon} />
                  {q.issues.map((issue) => <Alert key={issue.code} tone="warning">{issue.message}</Alert>)}
                  {fulfillment === 'delivery' && <p className="subtle" style={{ fontSize: 'var(--text-xs)' }}>Estimated in about {q.fulfillment.estimateMinutes} minutes after confirmation.</p>}
                </>
              ) : !quote.error && <Skeleton height={160} />}
              <Button variant="primary" size="lg" block loading={placing} disabled={!q?.canCheckout || !paymentMethod} onClick={place}>
                Place order{q ? ` · ${money(q.pricing.total)}` : ''}
              </Button>
              <p className="subtle" style={{ fontSize: 'var(--text-xs)', textAlign: 'center' }}>Totals are calculated and verified by the server.</p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function MyOrdersPage() {
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useQuery((signal) => api.list('/me/orders', { page, limit: 10 }, { signal }), [page]);
  return (
    <div className="stack">
      <PageHeader title="My orders" description="Track your orders across every business." />
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Skeleton height={300} /> : data.items.length === 0 ? (
        <EmptyState icon={ShoppingBag} title="No orders yet" description="When you place an order it will appear here." action={<Button variant="primary" to="/">Start shopping</Button>} />
      ) : (
        <div className="card">
          <ul className="list-plain">
            {data.items.map((order) => {
              const status = orderStatusMeta(order.status);
              return (
                <li key={order._id}>
                  <Link to={`/orders/${order._id}`} className="data-card" style={{ display: 'flex' }}>
                    <div className="data-card__body">
                      <div className="data-card__title"><span>{order.businessId?.name}</span><Badge tone={status.tone} dot>{status.label}</Badge></div>
                      <div className="data-card__row"><span>{order.orderNumber} · {formatDateTime(order.createdAt)}</span><strong className="tabular">{formatMoney(order.pricing.total, order.pricing.currency)}</strong></div>
                      <span className="subtle truncate" style={{ fontSize: 'var(--text-sm)' }}>{order.items.map((item) => `${item.quantity}× ${item.name}`).join(', ')}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Pagination meta={data.meta} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

function ReviewDialog({ item, onClose }) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [pending, setPending] = useState(false);
  const toast = useToast();
  const submit = async () => {
    setPending(true);
    try {
      await api.post('/me/reviews', { productId: item.productId, rating, comment });
      toast.success('Thanks for your review');
      onClose();
    } catch (error) {
      toast.fromError(error, 'Could not submit review');
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={`Review ${item.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={pending} onClick={submit}>Submit review</Button></>}>
      <div className="stack">
        <div className="row" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((value) => (
            <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} star${value > 1 ? 's' : ''}`} className="btn btn--ghost btn--icon" onClick={() => setRating(value)}>
              <Star fill={value <= rating ? 'var(--accent)' : 'none'} color={value <= rating ? 'var(--accent)' : 'var(--text-3)'} />
            </button>
          ))}
        </div>
        <Field label="Comment"><Textarea rows={4} value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2000} /></Field>
      </div>
    </Dialog>
  );
}

/**
 * Rebuilds a past order in the cart from the CURRENT catalog: variants and options are
 * matched by name, unavailable items are skipped and reported, prices are re-quoted.
 */
function ReorderButton({ order }) {
  const cart = useCart();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);

  const reorder = async () => {
    const business = order.businessId;
    if (cart.items.length && cart.business && cart.business._id !== business?._id) {
      const ok = await confirm({ title: 'Replace your cart?', description: `Your cart has items from ${cart.business.name}. Reordering starts a new cart for ${business?.name}.`, confirmLabel: 'Replace cart' });
      if (!ok) return;
      cart.clear();
    }
    setPending(true);
    let added = 0;
    const skipped = [];
    for (const item of order.items) {
      if (!item.productId) {
        skipped.push(item.name);
        continue;
      }
      try {
        const product = await api.get(`/storefront/products/${item.productId}`);
        if (!product.available) throw new Error('unavailable');
        const variants = (product.variants || []).filter((variant) => variant.active !== false);
        const variant = variants.length ? variants.find((candidate) => candidate._id === item.variantId || candidate.name === item.variantName) : null;
        if (variants.length && !variant) throw new Error('variant');
        const options = (item.options || [])
          .map((chosen) => product.optionGroups?.find((group) => group.name === chosen.group)?.options.find((option) => option.name === chosen.name))
          .filter(Boolean);
        const optionTotal = options.reduce((sum, option) => sum + (option.priceDelta || 0), 0);
        cart.add(
          { _id: product.businessId._id, name: product.businessId.name, slug: product.businessId.slug, currency: product.businessId.currency, locale: product.businessId.locale },
          { productId: product._id, name: product.name, imageUrl: product.images?.[0]?.url || '', variantId: variant?._id || null, variantName: variant?.name || '', options: options.map((option) => option._id), optionLabels: options.map((option) => option.name), quantity: item.quantity, priceHint: (variant ? variant.price : product.price) + optionTotal }
        );
        added += 1;
      } catch {
        skipped.push(item.name);
      }
    }
    setPending(false);
    if (!added) {
      toast.error('Nothing could be reordered', 'These items are no longer available.');
      return;
    }
    if (skipped.length) toast.info(`${added} item${added === 1 ? '' : 's'} added`, `Not available any more: ${skipped.join(', ')}`);
    else toast.success('Added to your cart', 'Prices are confirmed at checkout.');
    navigate('/cart');
  };

  return <Button variant="primary" icon={RotateCcw} loading={pending} onClick={reorder}>Order again</Button>;
}

export function MyOrderDetailPage() {
  const { orderId } = useParams();
  const [params] = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const [reviewing, setReviewing] = useState(null);
  const { data: order, loading, error, reload, setData } = useQuery((signal) => api.get(`/me/orders/${orderId}`, null, { signal }), [orderId]);

  if (error) return <ErrorState error={error} onRetry={reload} title={error.status === 404 ? 'Order not found' : undefined} />;
  if (loading || !order) return <Skeleton height={400} />;
  const money = (value) => formatMoney(value, order.pricing.currency);
  const status = orderStatusMeta(order.status, order.workflow);
  const cancellable = order.status === 'pending';

  const cancel = async () => {
    if (!(await confirm({ title: 'Cancel this order?', description: 'The business will be notified.', confirmLabel: 'Cancel order', tone: 'danger' }))) return;
    try {
      setData(await api.post(`/me/orders/${order._id}/cancel`, { reason: 'Cancelled by customer' }));
      toast.success('Order cancelled');
      reload();
    } catch (err) {
      toast.fromError(err, 'Could not cancel order');
    }
  };

  return (
    <div className="stack">
      {params.get('placed') && <Alert tone="success" icon={CheckCircle2} title="Order placed">{order.businessId?.name} has received your order {order.orderNumber}.</Alert>}
      <PageHeader
        breadcrumbs={[{ label: 'My orders', to: '/orders' }, { label: order.orderNumber }]}
        title={order.orderNumber}
        description={`${order.businessId?.name} · ${formatDateTime(order.createdAt)}`}
        actions={<>{cancellable && <Button variant="danger" onClick={cancel}>Cancel order</Button>}<Badge tone={status.tone} dot>{status.label}</Badge></>}
      />
      <div className="card card--pad"><OrderProgress status={order.status} workflow={order.workflow} history={order.statusHistory} fulfillmentType={order.fulfillment.type} formatTime={(value) => formatDateTime(value)} /></div>
      <div className="split">
        <Card title="Items" padded={false}>
          <ul className="list-plain">
            {order.items.map((item) => (
              <li key={item._id} className="data-card" style={{ display: 'flex' }}>
                <div className="data-card__body">
                  <div className="data-card__title"><span>{item.quantity} × {item.name}{item.variantName ? ` (${item.variantName})` : ''}</span><strong className="tabular">{money(item.lineTotal)}</strong></div>
                  {item.options?.length > 0 && <span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{item.options.map((option) => option.name).join(', ')}</span>}
                  {order.status === 'completed' && item.productId && <div><Button size="sm" variant="soft" icon={Star} onClick={() => setReviewing(item)}>Write a review</Button></div>}
                </div>
              </li>
            ))}
          </ul>
          <div className="card__body"><Summary pricing={order.pricing} money={money} coupon={order.coupon} /></div>
        </Card>
        <div className="stack">
          <Card title="Status">
            <ol className="timeline">
              {order.statusHistory.map((event, index) => (
                <li key={index}><strong>{orderStatusMeta(event.status).label}</strong><small>{formatDateTime(event.at)}{event.note ? ` · ${event.note}` : ''}</small></li>
              ))}
            </ol>
          </Card>
          <Card title="Details">
            <dl className="kv">
              <dt>Fulfillment</dt><dd>{order.fulfillment.type === 'delivery' ? 'Delivery' : 'Pickup'}</dd>
              {order.fulfillment.type === 'delivery' && <><dt>Address</dt><dd>{[order.fulfillment.address?.line1, order.fulfillment.address?.city].filter(Boolean).join(', ')}</dd></>}
              <dt>Payment</dt><dd>{PAYMENT_METHOD[order.payment.method]} · {PAYMENT_STATUS[order.payment.status]?.label}</dd>
              {order.fulfillment.estimatedReadyAt && !['completed', 'cancelled'].includes(order.status) && <><dt>Estimated</dt><dd>{formatDateTime(order.fulfillment.estimatedReadyAt)}</dd></>}
            </dl>
            <p className="subtle" style={{ fontSize: 'var(--text-xs)', marginTop: 12 }}>Live courier tracking is not available; status updates come from the business.</p>
          </Card>
          <ReorderButton order={order} />
          <Button variant="ghost" icon={ClipboardList} to={`/store/${order.businessId?.slug}`}>Visit {order.businessId?.name}</Button>
        </div>
      </div>
      {reviewing && <ReviewDialog item={reviewing} onClose={() => setReviewing(null)} />}
    </div>
  );
}
