import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, RotateCcw, ShoppingBag, Star, Store } from 'lucide-react';
import { api } from '../../api/client';
import { useCart } from '../../app/providers/CartProvider';
import { useConfirm, useToast } from '../../app/providers/FeedbackProvider';
import { PriceSummary } from '../../components/commerce/Commerce';
import { OrderProgress } from '../../components/feedback/OrderProgress';
import { OrderStatusBadge } from '../../components/feedback/StatusBadge';
import { Button } from '../../components/ui/Button';
import { FormDialog } from '../../components/ui/Dialog';
import { Alert, Avatar, Card, EmptyState, ErrorState, PageHeader, Pagination, Skeleton } from '../../components/ui/Display';
import { Field, RatingInput, Textarea } from '../../components/ui/Field';
import { FULFILLMENT_TYPE, isTerminalStatus, ORDER_STATUS } from '../../constants/enums';
import { orderStatusMeta, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_META } from '../../constants/status';
import { useAction, useQuery } from '../../hooks';
import { cartBusiness, matchOrderItem } from '../../utils/cart';
import { formatDateTime, formatMoney } from '../../utils/format';

export function MyOrdersPage() {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useQuery((signal) => api.list('/me/orders', { page, limit: 10 }, { signal }), [page]);

  let content;
  if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (!data) content = <Skeleton height={300} style={{ borderRadius: 'var(--radius-lg)' }} />;
  else if (data.items.length === 0) content = <EmptyState icon={ShoppingBag} title="No orders yet" description="When you place an order it will appear here." action={<Button variant="primary" to="/">Start shopping</Button>} />;
  else {
    content = (
      <div className="card">
        <ul className="list-plain">
          {data.items.map((order) => (
            <li key={order._id}>
              <Link to={`/orders/${order._id}`} className="order-row">
                <Avatar name={order.businessId?.name} src={order.businessId?.logoUrl} size="lg" square />
                <span className="order-row__body">
                  <span className="order-row__head"><strong>{order.businessId?.name}</strong><strong className="tabular">{formatMoney(order.pricing.total, order.pricing.currency)}</strong></span>
                  <span className="truncate muted">{order.items.map((item) => `${item.quantity}× ${item.name}`).join(', ')}</span>
                  <span className="row"><OrderStatusBadge status={order.status} /><small className="subtle">{order.orderNumber} · {formatDateTime(order.createdAt)}</small></span>
                </span>
                <ChevronRight aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        <Pagination meta={data.meta} onPage={setPage} />
      </div>
    );
  }
  return (
    <div className="stack">
      <PageHeader title="My orders" description="Track your orders across every business." />
      {content}
    </div>
  );
}

function ReviewDialog({ item, onClose }) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const toast = useToast();
  const submit = async () => {
    try {
      await api.post('/me/reviews', { productId: item.productId, rating, comment });
      toast.success('Thanks for your review');
      onClose();
    } catch (error) {
      toast.fromError(error, 'Could not submit review');
    }
  };
  return (
    <FormDialog open onClose={onClose} title={`Review ${item.name}`} onSubmit={submit} submitLabel="Submit review">
      <div className="stack">
        <RatingInput value={rating} onChange={setRating} />
        <Field label="Comment"><Textarea rows={4} value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2000} /></Field>
      </div>
    </FormDialog>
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

  const reorder = useAction(async () => {
    const results = await Promise.all(
      order.items.map(async (item) => {
        if (!item.productId) return { item };
        const product = await api.get(`/storefront/products/${item.productId}`).catch((error) => {
          // Gone from the catalog is expected; anything else (offline, server error) is not.
          if (error.status === 404) return null;
          throw error;
        });
        return { item, product, line: product && matchOrderItem(product, item) };
      })
    );
    const found = results.filter((result) => result.line);
    const skipped = results.filter((result) => !result.line).map((result) => result.item.name);
    if (!found.length) {
      toast.error('Nothing could be reordered', 'These items are no longer available.');
      return;
    }
    found.forEach(({ product, line }) => cart.add(cartBusiness(product), line));
    if (skipped.length) toast.info(`${found.length} item${found.length === 1 ? '' : 's'} added`, `Not available any more: ${skipped.join(', ')}`);
    else toast.success('Added to your cart', 'Prices are confirmed at checkout.');
    navigate('/cart');
  });

  const start = async () => {
    const business = order.businessId;
    if (cart.business && cart.business._id !== business?._id) {
      const replace = await confirm({ title: 'Replace your cart?', description: `Your cart has items from ${cart.business.name}. Reordering starts a new cart for ${business?.name}.`, confirmLabel: 'Replace cart' });
      if (!replace) return;
    }
    await reorder.run().catch((error) => toast.fromError(error, 'Could not reorder'));
  };

  return <Button variant="primary" icon={RotateCcw} loading={reorder.pending} onClick={start}>Order again</Button>;
}

export function MyOrderDetailPage() {
  const { orderId } = useParams();
  const [params] = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const [reviewing, setReviewing] = useState(null);
  const { data: order, error, reload } = useQuery((signal) => api.get(`/me/orders/${orderId}`, null, { signal }), [orderId], { keepPrevious: false });
  const cancellation = useAction(() => api.post(`/me/orders/${orderId}/cancel`, { reason: 'Cancelled by customer' }));

  if (error) return <ErrorState error={error} onRetry={reload} title={error.status === 404 ? 'Order not found' : undefined} />;
  if (!order) return <Skeleton height={400} style={{ borderRadius: 'var(--radius-lg)' }} />;

  const money = (value) => formatMoney(value, order.pricing.currency);
  const delivery = order.fulfillment.type === FULFILLMENT_TYPE.DELIVERY;
  const cancel = async () => {
    if (!(await confirm({ title: 'Cancel this order?', description: 'The business will be notified.', confirmLabel: 'Cancel order', cancelLabel: 'Keep order', tone: 'danger' }))) return;
    try {
      await cancellation.run();
      toast.success('Order cancelled');
    } catch (err) {
      toast.fromError(err, 'Could not cancel order');
    }
    // Reload either way: a refusal usually means the business already moved the order on.
    reload();
  };

  return (
    <div className="stack">
      {params.get('placed') && <Alert tone="success" icon={CheckCircle2} title="Order placed">{order.businessId?.name} has received your order {order.orderNumber}.</Alert>}
      <PageHeader
        breadcrumbs={[{ label: 'My orders', to: '/orders' }, { label: order.orderNumber }]}
        title={order.orderNumber}
        description={`${order.businessId?.name} · ${formatDateTime(order.createdAt)}`}
        actions={
          <>
            <OrderStatusBadge status={order.status} workflow={order.workflow} />
            {order.canCancel && <Button loading={cancellation.pending} onClick={cancel}>Cancel order</Button>}
            <ReorderButton order={order} />
          </>
        }
      />
      <div className="card card--pad"><OrderProgress status={order.status} workflow={order.workflow} history={order.statusHistory} fulfillmentType={order.fulfillment.type} formatTime={(value) => formatDateTime(value)} /></div>
      <div className="split">
        <Card title="Items" padded={false}>
          <ul className="list-plain">
            {order.items.map((item) => (
              <li key={item._id} className="data-card">
                <div className="data-card__body">
                  <div className="data-card__title"><span>{item.quantity} × {item.name}{item.variantName ? ` (${item.variantName})` : ''}</span><strong className="tabular">{money(item.lineTotal)}</strong></div>
                  {item.options?.length > 0 && <span className="subtle">{item.options.map((option) => option.name).join(', ')}</span>}
                  {order.status === ORDER_STATUS.COMPLETED && item.productId && <div><Button size="sm" variant="soft" icon={Star} onClick={() => setReviewing(item)}>Write a review</Button></div>}
                </div>
              </li>
            ))}
          </ul>
          <div className="card__body"><PriceSummary pricing={order.pricing} money={money} coupon={order.coupon} /></div>
        </Card>
        <div className="stack">
          <Card title="Details">
            <dl className="kv">
              <dt>Fulfillment</dt><dd>{delivery ? 'Delivery' : 'Pickup'}</dd>
              {delivery && <><dt>Address</dt><dd>{[order.fulfillment.address?.line1, order.fulfillment.address?.area, order.fulfillment.address?.city].filter(Boolean).join(', ')}</dd></>}
              <dt>Payment</dt><dd>{PAYMENT_METHOD_LABEL[order.payment.method]} · {PAYMENT_STATUS_META[order.payment.status]?.label}</dd>
              {order.fulfillment.estimatedReadyAt && !isTerminalStatus(order.status) && <><dt>Estimated</dt><dd>{formatDateTime(order.fulfillment.estimatedReadyAt)}</dd></>}
            </dl>
            <p className="fine-print">Live courier tracking is not available; status updates come from the business.</p>
          </Card>
          <Card title="History">
            <ol className="timeline">
              {order.statusHistory.map((event, index) => (
                <li key={index}><strong>{orderStatusMeta(event.status, order.workflow).label}</strong><small>{formatDateTime(event.at)}{event.note ? ` · ${event.note}` : ''}</small></li>
              ))}
            </ol>
          </Card>
          <Button variant="ghost" icon={Store} to={`/store/${order.businessId?.slug}`}>Visit {order.businessId?.name}</Button>
        </div>
      </div>
      {reviewing && <ReviewDialog item={reviewing} onClose={() => setReviewing(null)} />}
    </div>
  );
}
