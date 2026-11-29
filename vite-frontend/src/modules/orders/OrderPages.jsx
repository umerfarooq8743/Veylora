import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, ClipboardList, Phone, Printer, Truck, XCircle, MapPin, Store } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useToast, useConfirm } from '../../app/providers/FeedbackProvider';
import { useDebounced, useListParams, useQuery, useInterval } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { Alert, Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton, Tabs } from '../../components/ui/Display';
import { Dialog } from '../../components/ui/Dialog';
import { DataTable } from '../../components/tables/DataTable';
import { orderStatusMeta, PAYMENT_METHOD, PAYMENT_STATUS } from '../../constants/status';
import { OrderProgress } from '../../components/feedback/OrderProgress';
import { formatRelative, toDateInput } from '../../utils/format';

function StatusBadge({ status }) {
  const { workflow } = useWorkspace();
  const meta = orderStatusMeta(status, workflow);
  return <Badge tone={meta.tone} dot>{meta.label}</Badge>;
}

function useOrderList(defaults = {}) {
  const ws = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { sort: '-createdAt', ...defaults });
  const [search, setSearch] = useState(params.q);
  const debounced = useDebounced(search, 300);
  useEffect(() => {
    if (debounced !== params.q) update({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  const query = {
    page: params.page,
    limit: params.limit,
    q: params.q || undefined,
    sort: params.sort || undefined,
    status: params.status || undefined,
    paymentStatus: params.paymentStatus || undefined,
    fulfillmentType: params.fulfillmentType || undefined,
    assignedTo: params.assignedTo || undefined,
    from: params.from ? new Date(`${params.from}T00:00:00`).toISOString() : undefined,
    to: params.to ? new Date(`${params.to}T23:59:59`).toISOString() : undefined,
    branchId: ws.branchId || undefined
  };
  const result = useQuery((signal) => api.list(`/businesses/${ws.businessId}/orders`, query, { signal }), [JSON.stringify(query)]);
  return { ws, params, update, search, setSearch, query, ...result };
}

function orderColumns(ws) {
  return [
    { key: 'orderNumber', header: 'Order', mobile: 'title', render: (order) => <span><strong>{order.orderNumber}</strong> <span className="subtle">· {order.customer?.name}</span></span> },
    { key: 'createdAt', header: 'Placed', sortable: true, render: (order) => <span className="nowrap" title={ws.dateTime(order.createdAt)}>{formatRelative(order.createdAt)}</span> },
    { key: 'status', header: 'Status', sortable: true, render: (order) => <StatusBadge status={order.status} /> },
    { key: 'items', header: 'Items', hideable: true, render: (order) => <span className="truncate" style={{ maxWidth: 220, display: 'inline-block' }}>{order.items.map((item) => `${item.quantity}× ${item.name}`).join(', ')}</span> },
    { key: 'fulfillment', header: 'Fulfillment', render: (order) => (order.fulfillment?.type === 'delivery' ? <Badge><Truck />Delivery{order.fulfillment.assignedTo ? ` · ${order.fulfillment.assignedTo.name}` : ''}</Badge> : <Badge><Store />Pickup</Badge>) },
    { key: 'branch', header: 'Branch', defaultHidden: ws.branches.length <= 1, render: (order) => order.branchId?.name || '—' },
    { key: 'payment', header: 'Payment', render: (order) => <Badge tone={PAYMENT_STATUS[order.payment.status]?.tone}>{PAYMENT_METHOD[order.payment.method]} · {PAYMENT_STATUS[order.payment.status]?.label}</Badge> },
    { key: 'pricing.total', header: 'Total', align: 'right', sortable: true, render: (order) => <strong className="tabular">{ws.money(order.pricing.total)}</strong> }
  ];
}

export function OrdersPage() {
  const list = useOrderList();
  const { ws, params, update, data, loading, error, reload } = list;
  const navigate = useNavigate();
  const toast = useToast();
  const counts = useQuery((signal) => api.get(`/businesses/${ws.businessId}/orders/status-counts`, null, { signal }), [ws.businessId, data]);
  useInterval(reload, 30_000);

  const statuses = ws.workflow?.statuses || [];
  const tabs = [{ value: '', label: 'All' }, ...statuses.map((status) => ({ value: status.key, label: status.label, count: counts.data?.[status.key] || 0 }))];

  return (
    <div>
      <PageHeader title="Orders" description="Every order for this business. Updates automatically every 30 seconds." />
      <div style={{ marginBottom: 'var(--space-4)' }}>
        <Tabs label="Order status" value={params.status || ''} onChange={(value) => update({ status: value })} tabs={tabs} />
      </div>
      <DataTable
        id="orders"
        columns={orderColumns(ws)}
        rows={data?.items || []}
        meta={data?.meta}
        loading={loading}
        error={error}
        onRetry={reload}
        onPage={(page) => update({ page })}
        search={list.search}
        onSearch={list.setSearch}
        searchPlaceholder="Search order #, customer or phone"
        sort={params.sort}
        onSort={(sort) => update({ sort })}
        onRowClick={(order) => navigate(`${ws.base}/orders/${order._id}`)}
        onExport={ws.can('orders.export') ? () => api.download(`/businesses/${ws.businessId}/orders/export`, { ...list.query, page: undefined, limit: undefined }, 'orders.csv').catch((err) => toast.fromError(err, 'Export failed')) : undefined}
        filters={
          <>
            <Select value={params.fulfillmentType || ''} onChange={(event) => update({ fulfillmentType: event.target.value })} aria-label="Fulfillment" style={{ width: 'auto' }}>
              <option value="">All fulfillment</option><option value="delivery">Delivery</option><option value="pickup">Pickup</option>
            </Select>
            <Select value={params.paymentStatus || ''} onChange={(event) => update({ paymentStatus: event.target.value })} aria-label="Payment status" style={{ width: 'auto' }}>
              <option value="">Any payment</option>
              {Object.entries(PAYMENT_STATUS).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}
            </Select>
            <Input type="date" value={params.from || ''} max={params.to || toDateInput(new Date())} onChange={(event) => update({ from: event.target.value })} aria-label="From date" style={{ width: 'auto' }} />
            <Input type="date" value={params.to || ''} min={params.from} onChange={(event) => update({ to: event.target.value })} aria-label="To date" style={{ width: 'auto' }} />
          </>
        }
        empty={<EmptyState icon={ClipboardList} title={params.q || params.status ? 'No matching orders' : 'No orders yet'} description={params.q || params.status ? 'Try another filter.' : 'Orders placed on your storefront appear here.'} />}
      />
    </div>
  );
}

export function DeliveriesPage() {
  const list = useOrderList({ assignedTo: 'me' });
  const { ws, update, data, loading, error, reload } = list;
  const navigate = useNavigate();
  useInterval(reload, 30_000);
  return (
    <div>
      <PageHeader title="My deliveries" description="Orders assigned to you. Open an order to update its status." />
      <DataTable
        id="deliveries"
        columns={[
          { key: 'orderNumber', header: 'Order', mobile: 'title', render: (order) => <strong>{order.orderNumber}</strong> },
          { key: 'status', header: 'Status', render: (order) => <StatusBadge status={order.status} /> },
          { key: 'address', header: 'Address', render: (order) => [order.fulfillment?.address?.line1, order.fulfillment?.address?.city].filter(Boolean).join(', ') },
          { key: 'customer', header: 'Customer', render: (order) => <span>{order.customer?.name} <a href={`tel:${order.customer?.phone}`} className="subtle">{order.customer?.phone}</a></span> },
          { key: 'total', header: 'Collect', align: 'right', render: (order) => (order.payment.status === 'pending' && order.payment.method === 'cod' ? <strong>{ws.money(order.pricing.total)}</strong> : <Badge tone="success">Paid</Badge>) }
        ]}
        rows={data?.items || []}
        meta={data?.meta}
        loading={loading}
        error={error}
        onRetry={reload}
        onPage={(page) => update({ page })}
        onRowClick={(order) => navigate(`${ws.base}/orders/${order._id}`)}
        empty={<EmptyState icon={Truck} title="No deliveries assigned" description="When a manager assigns you a delivery, it appears here." />}
      />
    </div>
  );
}

function TransitionButtons({ order, onDone }) {
  const ws = useWorkspace();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, setPending] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');

  const move = async (status, extra = {}) => {
    setPending(status);
    try {
      await api.post(`/businesses/${ws.businessId}/orders/${order._id}/status`, { status, ...extra });
      toast.success(`Order ${orderStatusMeta(status, ws.workflow).label.toLowerCase()}`);
      onDone();
    } catch (error) {
      toast.fromError(error, 'Could not update the order');
    } finally {
      setPending(null);
    }
  };

  const forward = order.allowedTransitions.filter((status) => status !== 'cancelled');
  return (
    <>
      {forward.map((status, index) => (
        <Button key={status} variant={index === 0 ? 'primary' : 'secondary'} iconRight={index === 0 ? ArrowRight : undefined} loading={pending === status}
          onClick={async () => (status !== 'completed' || (await confirm({ title: 'Mark as completed?', description: order.payment.method === 'cod' ? 'Cash on delivery will be recorded as collected.' : undefined, confirmLabel: 'Complete' }))) && move(status)}>
          {orderStatusMeta(status, ws.workflow).label}
        </Button>
      ))}
      {order.allowedTransitions.includes('cancelled') && <Button variant="ghost" icon={XCircle} onClick={() => setCancelOpen(true)}>Cancel</Button>}
      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title={`Cancel ${order.orderNumber}?`} description="Reserved stock is released and the customer is notified."
        footer={<><Button onClick={() => setCancelOpen(false)}>Keep order</Button><Button variant="danger" loading={pending === 'cancelled'} onClick={async () => { await move('cancelled', { reason }); setCancelOpen(false); }}>Cancel order</Button></>}>
        <Field label="Reason" hint="Shared in the order history."><Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} /></Field>
      </Dialog>
    </>
  );
}

export function OrderDetailPage() {
  const { orderId } = useParams();
  const ws = useWorkspace();
  const toast = useToast();
  const { data: order, loading, error, reload, setData } = useQuery((signal) => api.get(`/businesses/${ws.businessId}/orders/${orderId}`, null, { signal }), [orderId]);
  const staff = useQuery((signal) => api.get(`/businesses/${ws.businessId}/orders/delivery-staff`, null, { signal }), [ws.businessId], { enabled: ws.can('delivery.manage') || ws.can('orders.edit') });
  const [notes, setNotes] = useState(null);

  if (error) return <ErrorState error={error} onRetry={reload} title={error.status === 404 ? 'Order not found' : undefined} />;
  if (loading || !order) return <Skeleton height={420} />;

  const edit = async (body, message) => {
    try {
      setData(await api.patch(`/businesses/${ws.businessId}/orders/${order._id}`, body));
      toast.success(message);
    } catch (err) {
      toast.fromError(err, 'Could not update the order');
    }
  };
  const recordPayment = async () => {
    try {
      await api.post(`/businesses/${ws.businessId}/payments/${order.payment._id}/events`, { type: 'paid' });
      toast.success('Payment recorded');
      reload();
    } catch (err) {
      toast.fromError(err, 'Could not record payment');
    }
  };
  const canEdit = ws.can('orders.edit');
  const terminal = ['completed', 'cancelled'].includes(order.status);

  return (
    <div className="stack">
      <PageHeader
        breadcrumbs={[{ label: 'Orders', to: `${ws.base}/orders` }, { label: order.orderNumber }]}
        title={<span className="row" style={{ gap: 12 }}>{order.orderNumber} <StatusBadge status={order.status} /></span>}
        description={`Placed ${ws.dateTime(order.createdAt)}${order.branchId?.name ? ` · ${order.branchId.name}` : ''}`}
        actions={<>{!terminal && <TransitionButtons order={order} onDone={reload} />}{ws.can('orders.read') && <Button icon={Printer} to={`${ws.base}/orders/${order._id}/invoice`}>Invoice</Button>}</>}
      />
      <div className="card card--pad"><OrderProgress status={order.status} workflow={ws.workflow} history={order.statusHistory} fulfillmentType={order.fulfillment.type} formatTime={(value) => ws.dateTime(value)} /></div>
      {order.notes && <Alert tone="info" title="Customer note">{order.notes}</Alert>}
      <div className="split">
        <div className="stack">
          <Card title="Items" padded={false}>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Item</th><th className="col-num">Qty</th><th className="col-num">Price</th><th className="col-num">Total</th></tr></thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr key={item._id}>
                      <td><strong>{item.name}</strong>{item.variantName && <span className="subtle"> · {item.variantName}</span>}{item.options?.length > 0 && <div className="subtle" style={{ fontSize: 'var(--text-xs)' }}>{item.options.map((option) => option.name).join(', ')}</div>}</td>
                      <td className="col-num">{item.quantity}</td>
                      <td className="col-num">{ws.money(item.unitPrice)}</td>
                      <td className="col-num">{ws.money(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card__body">
              <dl className="kv" style={{ maxWidth: 360, marginLeft: 'auto' }}>
                <dt>Subtotal</dt><dd>{ws.money(order.pricing.subtotal)}</dd>
                {order.pricing.discountTotal > 0 && <><dt>Discount {order.coupon?.code && `(${order.coupon.code})`}</dt><dd>−{ws.money(order.pricing.discountTotal)}</dd></>}
                {order.pricing.deliveryFee > 0 && <><dt>Delivery</dt><dd>{ws.money(order.pricing.deliveryFee)}</dd></>}
                {order.pricing.taxTotal > 0 && <><dt>Tax {order.pricing.taxInclusive && '(included)'}</dt><dd>{ws.money(order.pricing.taxTotal)}</dd></>}
                <dt style={{ fontWeight: 650, color: 'var(--text)' }}>Total</dt><dd style={{ fontWeight: 700 }}>{ws.money(order.pricing.total)}</dd>
              </dl>
            </div>
          </Card>
          <Card title="Activity">
            <ol className="timeline">
              {order.statusHistory.map((event, index) => (
                <li key={index}><strong>{orderStatusMeta(event.status, ws.workflow).label}</strong><small>{ws.dateTime(event.at)}{event.by?.name ? ` · ${event.by.name}` : ''}{event.note ? ` · ${event.note}` : ''}</small></li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="stack">
          <Card title="Customer">
            <div className="stack stack--sm">
              <strong>{order.customer?.name}</strong>
              {order.customer?.phone && <a href={`tel:${order.customer.phone}`} className="row" style={{ gap: 6 }}><Phone size={14} />{order.customer.phone}</a>}
              <span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{order.customer?.email}</span>
              {ws.can('customers.read') && ws.hasModule('customers') && <Link to={`${ws.base}/customers/${order.customerId}`} className="muted" style={{ fontSize: 'var(--text-sm)' }}>View customer profile →</Link>}
            </div>
          </Card>
          <Card title={order.fulfillment.type === 'delivery' ? 'Delivery' : 'Pickup'}>
            <div className="stack">
              {order.fulfillment.type === 'delivery' && <p className="row" style={{ gap: 6, alignItems: 'flex-start' }}><MapPin size={16} style={{ marginTop: 3 }} />{[order.fulfillment.address?.line1, order.fulfillment.address?.area, order.fulfillment.address?.city].filter(Boolean).join(', ')}{order.fulfillment.zoneName ? ` (${order.fulfillment.zoneName})` : ''}</p>}
              {order.fulfillment.estimatedReadyAt && <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>Estimated: {ws.dateTime(order.fulfillment.estimatedReadyAt)}</p>}
              {order.fulfillment.type === 'delivery' && (ws.can('delivery.manage') || canEdit) && !terminal && (
                <Field label="Assigned to" hint={staff.data?.length === 0 ? 'Invite team members with the Delivery Staff role to assign deliveries.' : undefined}>
                  <Select value={order.fulfillment.assignedTo?._id || ''} onChange={(event) => edit({ assignedTo: event.target.value || null }, 'Delivery assignment updated')} placeholder="Unassigned">
                    {(staff.data || []).map((person) => <option key={person._id} value={person._id}>{person.name}</option>)}
                  </Select>
                </Field>
              )}
              {order.fulfillment.assignedTo && (terminal || !(ws.can('delivery.manage') || canEdit)) && <p style={{ fontSize: 'var(--text-sm)' }}>Assigned to <strong>{order.fulfillment.assignedTo.name}</strong></p>}
            </div>
          </Card>
          <Card title="Payment">
            <dl className="kv">
              <dt>Method</dt><dd>{PAYMENT_METHOD[order.payment.method]}</dd>
              <dt>Status</dt><dd><Badge tone={PAYMENT_STATUS[order.payment.status]?.tone}>{PAYMENT_STATUS[order.payment.status]?.label}</Badge></dd>
            </dl>
            {order.payment._id && order.payment.status === 'pending' && ws.can('payments.update') && ws.hasModule('payments') && <Button size="sm" style={{ marginTop: 12 }} onClick={recordPayment}>Record payment received</Button>}
          </Card>
          {canEdit && (
            <Card title="Internal notes" subtitle="Visible to your team only.">
              <div className="stack stack--sm">
                <Textarea rows={3} value={notes ?? order.internalNotes ?? ''} onChange={(event) => setNotes(event.target.value)} maxLength={2000} aria-label="Internal notes" />
                {notes !== null && notes !== order.internalNotes && <div><Button size="sm" variant="primary" onClick={() => edit({ internalNotes: notes }, 'Notes saved').then(() => setNotes(null))}>Save notes</Button></div>}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/** Print-friendly invoice; use the browser's "Save as PDF" for a PDF copy. */
export function InvoicePage() {
  const { orderId } = useParams();
  const ws = useWorkspace();
  const { data, loading, error, reload } = useQuery((signal) => api.get(`/businesses/${ws.businessId}/orders/${orderId}/invoice`, null, { signal }), [orderId]);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) return <Skeleton height={500} />;
  const { order, business } = data;
  return (
    <div className="stack">
      <div className="row row--between no-print">
        <Button variant="ghost" to={`${ws.base}/orders/${orderId}`}>← Back to order</Button>
        <Button variant="primary" icon={Printer} onClick={() => window.print()}>Print / Save as PDF</Button>
      </div>
      <article className="invoice">
        <div className="row row--between" style={{ alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ fontSize: 24 }}>{business.name}</h1>
            <p style={{ color: '#555', fontSize: 13 }}>{[business.address?.line1, business.address?.city, business.address?.country].filter(Boolean).join(', ')}</p>
            <p style={{ color: '#555', fontSize: 13 }}>{[business.contact?.phone, business.contact?.email].filter(Boolean).join(' · ')}</p>
            {business.taxRegistration && <p style={{ color: '#555', fontSize: 13 }}>{business.taxLabel} reg. {business.taxRegistration}</p>}
          </div>
          <div style={{ textAlign: 'right' }}>
            <h2 style={{ fontSize: 20, letterSpacing: '0.04em' }}>INVOICE</h2>
            <p style={{ fontSize: 13 }}><strong>{data.invoiceNumber}</strong></p>
            <p style={{ fontSize: 13, color: '#555' }}>Order {order.orderNumber}</p>
            <p style={{ fontSize: 13, color: '#555' }}>{ws.date(data.issuedAt)}</p>
          </div>
        </div>
        <div style={{ margin: '28px 0', fontSize: 13 }}>
          <strong>Bill to</strong>
          <p>{order.customer.name}</p>
          <p style={{ color: '#555' }}>{order.customer.phone} {order.customer.email}</p>
          {order.fulfillment.type === 'delivery' && <p style={{ color: '#555' }}>{[order.fulfillment.address?.line1, order.fulfillment.address?.city].filter(Boolean).join(', ')}</p>}
        </div>
        <table>
          <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item._id}><td>{item.name}{item.variantName ? ` (${item.variantName})` : ''}{item.options?.length ? ` — ${item.options.map((o) => o.name).join(', ')}` : ''}</td><td className="num">{item.quantity}</td><td className="num">{ws.money(item.unitPrice)}</td><td className="num">{ws.money(item.lineTotal)}</td></tr>
            ))}
          </tbody>
        </table>
        <table style={{ width: 320, marginLeft: 'auto', marginTop: 16 }}>
          <tbody>
            <tr><td>Subtotal</td><td className="num">{ws.money(order.pricing.subtotal)}</td></tr>
            {order.pricing.discountTotal > 0 && <tr><td>Discount</td><td className="num">−{ws.money(order.pricing.discountTotal)}</td></tr>}
            {order.pricing.deliveryFee > 0 && <tr><td>Delivery</td><td className="num">{ws.money(order.pricing.deliveryFee)}</td></tr>}
            {order.pricing.taxTotal > 0 && <tr><td>{business.taxLabel} {order.pricing.taxRate}%{order.pricing.taxInclusive ? ' (included)' : ''}</td><td className="num">{ws.money(order.pricing.taxTotal)}</td></tr>}
            <tr><td><strong>Total</strong></td><td className="num"><strong>{ws.money(order.pricing.total)}</strong></td></tr>
            <tr><td>Payment</td><td className="num">{PAYMENT_METHOD[order.payment.method]} · {PAYMENT_STATUS[order.payment.status]?.label}</td></tr>
          </tbody>
        </table>
        {data.footer && <p style={{ marginTop: 32, fontSize: 12, color: '#555' }}>{data.footer}</p>}
      </article>
    </div>
  );
}
