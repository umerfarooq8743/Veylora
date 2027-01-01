import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Banknote, Bike, CheckCircle2, CreditCard, MapPin, ShoppingCart, Store, TicketPercent, Trash2, XCircle } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../app/providers/AuthProvider';
import { useCart } from '../../app/providers/CartProvider';
import { useConfirm } from '../../app/providers/FeedbackProvider';
import { moneyFor, PriceSummary, ProductImage, QuantityStepper } from '../../components/commerce/Commerce';
import { Button } from '../../components/ui/Button';
import { Alert, Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/Display';
import { Checkbox, ChoiceCard, Field, Input, Segmented, Select, Textarea } from '../../components/ui/Field';
import { FULFILLMENT_TYPE, PAYMENT_METHOD } from '../../constants/enums';
import { PAYMENT_METHOD_LABEL } from '../../constants/status';
import { useDebounced, useQuery } from '../../hooks';
import { checkoutKeys } from '../../utils/cart';
import { uuid } from '../../utils/format';

const NEW_ADDRESS = 'new';
const { DELIVERY, PICKUP } = FULFILLMENT_TYPE;

/**
 * Authoritative quote for the current cart (debounced). `settled` is false while the shown
 * numbers belong to an older request.
 */
function useQuote(enabled, body) {
  const key = JSON.stringify(body);
  const debouncedKey = useDebounced(key, 250);
  const query = useQuery((signal) => api.post('/me/cart/quote', JSON.parse(debouncedKey), { signal }), [debouncedKey], { enabled: enabled && body.items.length > 0 });
  return { ...query, settled: key === debouncedKey && !query.loading && Boolean(query.data) };
}

function CartLine({ item, line, problem, money }) {
  const cart = useCart();
  const choices = [item.variantName, ...(item.optionLabels || [])].filter(Boolean).join(' · ');
  return (
    <li className="cart-line">
      <ProductImage src={item.imageUrl} name={item.name} />
      <div className="cart-line__body">
        <div className="cart-line__head">
          <strong>{item.name}</strong>
          <strong className="tabular">{money((line?.unitPrice ?? item.priceHint) * item.quantity)}</strong>
        </div>
        {choices && <span className="subtle">{choices}</span>}
        {problem && <Badge tone="danger"><AlertTriangle />{problem.message}</Badge>}
        {line && item.priceHint && line.unitPrice !== item.priceHint ? <Badge tone="warning">Price updated to {money(line.unitPrice)}</Badge> : null}
        <div className="row row--between">
          <QuantityStepper value={item.quantity} label={`Quantity for ${item.name}`} onChange={(quantity) => cart.setQuantity(item.key, quantity)} />
          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => cart.remove(item.key)} aria-label={`Remove ${item.name}`}>Remove</Button>
        </div>
      </div>
    </li>
  );
}

export function CartPage() {
  const cart = useCart();
  const { isAuthenticated } = useAuth();
  const confirm = useConfirm();
  const quote = useQuote(isAuthenticated && Boolean(cart.business), { businessId: cart.business?._id, items: cart.toRequest(), fulfillment: { type: PICKUP } });

  if (!cart.items.length) {
    return <EmptyState icon={ShoppingCart} title="Your cart is empty" description="Browse businesses and add something you'd like to order." action={<Button variant="primary" to="/">Start shopping</Button>} />;
  }

  const money = moneyFor(cart.business);
  // The quote refers to lines by position, so positions only match once it has caught up.
  const byIndex = (list) => new Map((quote.settled ? list || [] : []).map((entry) => [entry.index, entry]));
  const lines = byIndex(quote.data?.lines);
  const unavailable = byIndex(quote.data?.unavailable);
  const estimated = cart.items.reduce((sum, item) => sum + (item.priceHint || 0) * item.quantity, 0);
  const clear = async () => {
    if (await confirm({ title: 'Clear cart?', description: 'Every item is removed.', confirmLabel: 'Clear', tone: 'danger' })) cart.clear();
  };

  let totals;
  if (!isAuthenticated) {
    totals = (
      <>
        <dl className="kv price-summary"><dt className="price-summary__total">Estimated subtotal</dt><dd className="price-summary__total">{money(estimated)}</dd></dl>
        <p className="fine-print">Final prices, delivery and tax are confirmed by the business at checkout.</p>
      </>
    );
  } else if (quote.error) totals = <Alert tone="danger">{quote.error.message}</Alert>;
  else if (quote.data) totals = <div className="settling" data-settled={quote.settled}><PriceSummary pricing={{ ...quote.data.pricing, deliveryFee: 0 }} money={money} /></div>;
  else totals = <Skeleton height={80} />;

  return (
    <div className="stack">
      <PageHeader title="Your cart" description={<>Ordering from <Link to={`/store/${cart.business.slug}`} className="link">{cart.business.name}</Link></>} />
      <div className="split">
        <Card padded={false} title={`${cart.count} item${cart.count === 1 ? '' : 's'}`} actions={<Button size="sm" variant="ghost" onClick={clear}>Clear</Button>}>
          <ul className="list-plain">
            {cart.items.map((item, index) => <CartLine key={item.key} item={item} line={lines.get(index)} problem={unavailable.get(index)} money={money} />)}
          </ul>
        </Card>
        <Card title="Summary" className="sticky-card">
          <div className="stack">
            {totals}
            {quote.data?.issues?.filter((issue) => issue.code !== 'zone_required').map((issue) => <Alert key={issue.code} tone="warning">{issue.message}</Alert>)}
            {isAuthenticated
              ? <Button variant="primary" size="lg" block to="/checkout" disabled={unavailable.size > 0}>Continue to checkout</Button>
              : <Button variant="primary" size="lg" block to="/login?next=/checkout">Sign in to check out</Button>}
            {unavailable.size > 0 && <p className="fine-print">Remove unavailable items to continue.</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}

function CheckoutProblem({ problem }) {
  const { unavailable = [], issues = [], coupon } = problem.details || {};
  return (
    <Alert tone="danger" title={problem.message}>
      {unavailable.map((item) => <div key={item.index}>{item.name || 'An item'}: {item.message}</div>)}
      {issues.map((issue) => <div key={issue.code}>{issue.message}</div>)}
      {coupon && !coupon.valid && <div>{coupon.message}</div>}
    </Alert>
  );
}

function CouponForm({ coupon, onApply }) {
  const [draft, setDraft] = useState('');
  const remove = () => {
    setDraft('');
    onApply('');
  };
  return (
    <>
      <form className="row row--nowrap" onSubmit={(event) => { event.preventDefault(); onApply(draft.trim()); }}>
        <Input icon={TicketPercent} value={draft} onChange={(event) => setDraft(event.target.value.toUpperCase())} placeholder="Coupon code" aria-label="Coupon code" />
        <Button type="submit" disabled={!draft.trim()}>Apply</Button>
      </form>
      {coupon && (
        <Alert tone={coupon.valid ? 'success' : 'warning'} icon={coupon.valid ? CheckCircle2 : XCircle}>
          <span className="row row--between">{coupon.message}<Button size="sm" variant="ghost" onClick={remove}>Remove</Button></span>
        </Alert>
      )}
    </>
  );
}

function AddressPicker({ addresses, selectedId, onSelect, draft, onDraft, save, onSave }) {
  const set = (field) => (event) => onDraft({ ...draft, [field]: event.target.value });
  return (
    <>
      {addresses.length > 0 && (
        <div className="stack stack--sm" role="radiogroup" aria-label="Delivery address">
          {addresses.map((item) => (
            <ChoiceCard key={item._id} name="address" checked={selectedId === item._id} onChange={() => onSelect(item._id)} title={item.label} description={[item.line1, item.area, item.city].filter(Boolean).join(', ')} />
          ))}
          <ChoiceCard name="address" checked={selectedId === NEW_ADDRESS} onChange={() => onSelect(NEW_ADDRESS)} title="Use a new address" />
        </div>
      )}
      {selectedId === NEW_ADDRESS && (
        <div className="form-grid">
          <Field label="Street address" className="span-2" required><Input icon={MapPin} value={draft.line1} onChange={set('line1')} autoComplete="street-address" /></Field>
          <Field label="Area"><Input value={draft.area} onChange={set('area')} /></Field>
          <Field label="City"><Input value={draft.city} onChange={set('city')} autoComplete="address-level2" /></Field>
          <div className="span-2"><Checkbox checked={save} onChange={onSave} label="Save this address" /></div>
        </div>
      )}
    </>
  );
}

export function CheckoutPage() {
  const cart = useCart();
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const money = moneyFor(cart.business);
  const addresses = user.addresses || [];
  const defaultAddress = addresses.find((address) => address.isDefault) || addresses[0];
  const [fulfillment, setFulfillment] = useState(DELIVERY);
  const [zoneId, setZoneId] = useState('');
  const [addressId, setAddressId] = useState(defaultAddress?._id || NEW_ADDRESS);
  const [draft, setDraft] = useState({ line1: '', area: '', city: '' });
  const [saveAddress, setSaveAddress] = useState(true);
  const [phone, setPhone] = useState(user.phone || defaultAddress?.phone || '');
  const [notes, setNotes] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [chosenPayment, setPaymentMethod] = useState('');
  const [placing, setPlacing] = useState(false);
  const [problem, setProblem] = useState(null);
  const keys = useMemo(() => checkoutKeys(window.sessionStorage, uuid), []);

  const delivery = fulfillment === DELIVERY;
  const quote = useQuote(Boolean(cart.business), {
    businessId: cart.business?._id,
    items: cart.toRequest(),
    couponCode: couponCode || undefined,
    fulfillment: { type: fulfillment, zoneId: (delivery && zoneId) || undefined }
  });
  const q = quote.data;
  const paymentMethod = q?.paymentMethods.includes(chosenPayment) ? chosenPayment : q?.paymentMethods[0];

  useEffect(() => {
    if (!q) return;
    if (!q.fulfillment.allowDelivery && q.fulfillment.allowPickup) setFulfillment(PICKUP);
    else if (!q.fulfillment.allowPickup && q.fulfillment.allowDelivery) setFulfillment(DELIVERY);
  }, [q]);

  if (!cart.items.length) return <EmptyState icon={ShoppingCart} title="Your cart is empty" action={<Button variant="primary" to="/">Start shopping</Button>} />;

  const address = addressId === NEW_ADDRESS ? draft : addresses.find((item) => item._id === addressId);

  const rememberAddress = () =>
    api
      .post('/me/addresses', { label: 'Home', ...draft, phone, isDefault: !addresses.length })
      .then(refresh)
      .catch(() => {
        // The order is already placed; the address can be saved again from the account page.
      });

  const place = async () => {
    setProblem(null);
    if (delivery && !address?.line1?.trim()) return setProblem({ message: 'Enter a delivery address.' });
    if (q.requirePhone && !phone.trim()) return setProblem({ message: 'Enter a phone number so the business can reach you.' });
    const order = {
      businessId: cart.business._id,
      items: cart.toRequest(),
      couponCode: couponCode || undefined,
      paymentMethod,
      notes,
      fulfillment: {
        type: fulfillment,
        zoneId: (delivery && zoneId) || undefined,
        phone,
        address: delivery ? { line1: address.line1, area: address.area || '', city: address.city || '' } : undefined
      }
    };
    setPlacing(true);
    try {
      // The checkout response carries meta (replayed), so the client returns { data, meta }.
      const { data: placed } = await api.post('/me/checkout', { ...order, idempotencyKey: keys.for(order) });
      keys.clear();
      if (delivery && addressId === NEW_ADDRESS && saveAddress) rememberAddress();
      cart.clear();
      navigate(`/orders/${placed._id}?placed=1`, { replace: true });
    } catch (error) {
      if (error.status && error.status < 500) {
        keys.clear();
        const invalid = error.code === 'CHECKOUT_INVALID';
        setProblem(invalid ? { message: 'Your cart changed. Review the items below.', details: error.details } : error);
        if (invalid) quote.reload();
      } else {
        // Network/server error: the key is kept, so retrying the same order is de-duplicated.
        setProblem({ message: `${error.message} You can safely try again — the same order is never placed twice.` });
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setPlacing(false);
    }
    return undefined;
  };

  return (
    <div className="stack">
      <PageHeader title="Checkout" breadcrumbs={[{ label: 'Cart', to: '/cart' }, { label: 'Checkout' }]} description={`Ordering from ${cart.business.name}`} />
      {problem && <CheckoutProblem problem={problem} />}
      <div className="split">
        <div className="stack stack--lg">
          <Card title="How would you like it?">
            <div className="stack">
              {q?.fulfillment.allowDelivery && q.fulfillment.allowPickup && (
                <Segmented label="Fulfillment method" value={fulfillment} onChange={setFulfillment} options={[{ value: DELIVERY, label: 'Delivery', icon: Bike }, { value: PICKUP, label: 'Pickup', icon: Store }]} />
              )}
              {delivery ? (
                <>
                  {q?.fulfillment.zones?.length > 0 && (
                    <Field label="Delivery area" required>
                      <Select value={zoneId} onChange={(event) => setZoneId(event.target.value)} placeholder="Choose your area" options={q.fulfillment.zones.map((zone) => ({ value: zone._id, label: `${zone.name} · ${money(zone.fee)}${zone.minimumOrder ? ` · min ${money(zone.minimumOrder)}` : ''}` }))} />
                    </Field>
                  )}
                  <AddressPicker addresses={addresses} selectedId={addressId} onSelect={setAddressId} draft={draft} onDraft={setDraft} save={saveAddress} onSave={setSaveAddress} />
                </>
              ) : (
                <Alert tone="info" icon={Store}>Pick up from {q?.branch?.name || cart.business.name}. You'll be notified when your order is ready.</Alert>
              )}
            </div>
          </Card>
          <Card title="Contact">
            <div className="stack">
              <Field label="Phone number" required={q?.requirePhone} hint="The business uses this to contact you about the order.">
                <Input type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+92 300 1234567" />
              </Field>
              {q?.allowOrderNotes && <Field label="Notes for the business"><Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} placeholder="Allergies, gate code, preferred time…" /></Field>}
            </div>
          </Card>
          <Card title="Payment">
            {!q && <Skeleton height={48} />}
            {q && !paymentMethod && <Alert tone="warning">This business has no payment methods available right now.</Alert>}
            {paymentMethod && (
              <div className="stack stack--sm" role="radiogroup" aria-label="Payment method">
                {q.paymentMethods.map((method) => (
                  <ChoiceCard key={method} name="payment" checked={paymentMethod === method} onChange={() => setPaymentMethod(method)} icon={method === PAYMENT_METHOD.CARD ? CreditCard : Banknote} title={PAYMENT_METHOD_LABEL[method]} />
                ))}
              </div>
            )}
          </Card>
        </div>
        <Card title="Order summary" className="sticky-card">
          <div className="stack">
            {quote.error && <ErrorState error={quote.error} onRetry={quote.reload} />}
            {!q && !quote.error && <Skeleton height={160} />}
            {q && (
              <div className="stack settling" data-settled={quote.settled}>
                <ul className="list-plain stack stack--sm">
                  {q.lines.map((line) => (
                    <li key={line.index} className="summary-line">
                      <span><span className="tabular">{line.quantity} ×</span> {line.name}{line.variantName ? ` (${line.variantName})` : ''}</span>
                      <span className="tabular">{money(line.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
                {q.unavailable.map((item) => <Alert key={item.index} tone="danger">{item.name || 'An item'}: {item.message} <Link to="/cart" className="link">Edit cart</Link></Alert>)}
                <CouponForm coupon={q.coupon} onApply={setCouponCode} />
                <PriceSummary pricing={q.pricing} money={money} coupon={q.coupon} />
                {q.issues.map((issue) => <Alert key={issue.code} tone="warning">{issue.message}</Alert>)}
                {delivery && <p className="fine-print">Estimated in about {q.fulfillment.estimateMinutes} minutes after confirmation.</p>}
              </div>
            )}
            <Button variant="primary" size="lg" block loading={placing} disabled={!quote.settled || !q.canCheckout || !paymentMethod} onClick={place}>
              Place order{q ? ` · ${money(q.pricing.total)}` : ''}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
