import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CreditCard, Megaphone, MessageSquareText, Plus, TicketPercent, Trash2, EyeOff, Eye, Reply } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useToast, useConfirm } from '../../app/providers/FeedbackProvider';
import { useListParams, useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Switch, Textarea, useForm } from '../../components/ui/Field';
import { Alert, Badge, EmptyState, PageHeader, StatCard, Tabs } from '../../components/ui/Display';
import { Dialog } from '../../components/ui/Dialog';
import { DataTable } from '../../components/tables/DataTable';
import { PAYMENT_METHOD, PAYMENT_STATUS } from '../../constants/status';
import { formatRelative, toDateInput } from '../../utils/format';

export function PaymentsPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { sort: '-createdAt' });
  const [active, setActive] = useState(null);
  const [form, setForm] = useState({ type: 'paid', amount: '', reference: '', note: '' });
  const query = { page: params.page, limit: params.limit, sort: params.sort, status: params.status || undefined, method: params.method || undefined };
  const { data, loading, error, reload } = useQuery((signal) => api.list(`/businesses/${ws.businessId}/payments`, query, { signal }), [JSON.stringify(query)]);
  const summary = useQuery((signal) => api.get(`/businesses/${ws.businessId}/payments/summary`, null, { signal }), [data]);
  const card = summary.data?.providers?.find((provider) => provider.key === 'stripe');

  const submit = async () => {
    try {
      await api.post(`/businesses/${ws.businessId}/payments/${active._id}/events`, { type: form.type, amount: form.amount === '' ? undefined : Number(form.amount), reference: form.reference, note: form.note });
      toast.success('Payment updated');
      setActive(null);
      reload();
    } catch (err) {
      toast.fromError(err, 'Could not update payment');
    }
  };

  return (
    <div className="stack">
      <PageHeader title="Payments" description="Reconcile cash and record refunds. Totals come from recorded payment events." />
      <div className="grid grid--4">
        <StatCard label="Collected" value={ws.money(summary.data?.collected || 0)} loading={!summary.data} />
        <StatCard label="Refunded" value={ws.money(summary.data?.refunded || 0)} loading={!summary.data} />
        <StatCard label="Net" value={ws.money(summary.data?.net || 0)} loading={!summary.data} />
        <StatCard label="Outstanding" value={ws.money(summary.data?.outstanding || 0)} hint="Pending COD / cash" loading={!summary.data} />
      </div>
      {card && !card.configured && <Alert tone="info" title="Card payments are not enabled">Cash on delivery and cash are available. Online card payments need a payment provider (e.g. Stripe) configured by the platform administrator with live credentials and webhooks.</Alert>}
      <DataTable
        id="payments"
        columns={[
          { key: 'reference', header: 'Order', mobile: 'title', render: (payment) => <strong>{payment.reference}</strong> },
          { key: 'customer', header: 'Customer', render: (payment) => payment.customerId?.name || '—' },
          { key: 'method', header: 'Method', render: (payment) => PAYMENT_METHOD[payment.method] },
          { key: 'status', header: 'Status', sortable: true, render: (payment) => <Badge tone={PAYMENT_STATUS[payment.status]?.tone}>{PAYMENT_STATUS[payment.status]?.label}</Badge> },
          { key: 'amount', header: 'Amount', sortable: true, align: 'right', render: (payment) => <span className="tabular">{ws.money(payment.amount)}{payment.refundedAmount > 0 && <span className="subtle"> (−{ws.money(payment.refundedAmount)})</span>}</span> },
          { key: 'createdAt', header: 'Date', sortable: true, render: (payment) => ws.date(payment.createdAt) },
          { key: 'actions', header: '', render: (payment) => ws.can('payments.update') && <Button size="sm" onClick={() => { setActive(payment); setForm({ type: payment.status === 'pending' ? 'paid' : 'refund', amount: '', reference: '', note: '' }); }}>Record</Button> }
        ]}
        rows={data?.items || []}
        meta={data?.meta}
        loading={loading}
        error={error}
        onRetry={reload}
        onPage={(page) => update({ page })}
        sort={params.sort}
        onSort={(sort) => update({ sort })}
        filters={
          <>
            <Select value={params.status || ''} onChange={(event) => update({ status: event.target.value })} aria-label="Status" style={{ width: 'auto' }}>
              <option value="">All statuses</option>
              {Object.entries(PAYMENT_STATUS).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}
            </Select>
            <Select value={params.method || ''} onChange={(event) => update({ method: event.target.value })} aria-label="Method" style={{ width: 'auto' }}>
              <option value="">All methods</option>
              {Object.entries(PAYMENT_METHOD).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </>
        }
        empty={<EmptyState icon={CreditCard} title="No payments yet" description="A payment record is created for every order." />}
      />
      <Dialog open={Boolean(active)} onClose={() => setActive(null)} title={`Payment ${active?.reference || ''}`} description={active && `${ws.money(active.amount)} · ${PAYMENT_STATUS[active.status]?.label}`}
        footer={<><Button onClick={() => setActive(null)}>Cancel</Button><Button variant="primary" onClick={submit}>Save</Button></>}>
        <div className="stack">
          <Field label="Action">
            <Select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
              {['pending', 'failed'].includes(active?.status) && <option value="paid">Mark as paid</option>}
              {active?.status === 'pending' && <option value="failed">Mark as failed</option>}
              {['paid', 'partially_refunded'].includes(active?.status) && <option value="refund">Record refund</option>}
              <option value="note">Add note</option>
            </Select>
          </Field>
          {form.type === 'refund' && <Field label="Refund amount" hint={`Up to ${ws.money((active?.amount || 0) - (active?.refundedAmount || 0))}. Leave empty for a full refund.`}><Input type="number" min="0" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></Field>}
          <Field label="Reference"><Input value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} placeholder="Receipt or transaction number" /></Field>
          <Field label="Note"><Input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></Field>
          {active?.events?.length > 0 && (
            <ol className="timeline">
              {active.events.map((event, index) => <li key={index}><strong>{event.type}</strong>{event.amount ? ` · ${ws.money(event.amount)}` : ''}<small>{ws.dateTime(event.at)}{event.note ? ` · ${event.note}` : ''}</small></li>)}
            </ol>
          )}
        </div>
      </Dialog>
    </div>
  );
}

const EMPTY_COUPON = { code: '', description: '', type: 'percentage', value: 10, maxDiscount: '', minimumOrderAmount: 0, startsAt: '', expiresAt: '', usageLimit: '', perCustomerLimit: 1, active: true };

export function CouponsPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const confirm = useConfirm();
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useQuery((signal) => api.list(`/businesses/${ws.businessId}/coupons`, { page, limit: 20 }, { signal }), [page]);
  const [editing, setEditing] = useState(null);
  const form = useForm(EMPTY_COUPON);

  const open = (coupon) => {
    form.setValues(coupon ? { ...EMPTY_COUPON, ...coupon, maxDiscount: coupon.maxDiscount ?? '', usageLimit: coupon.usageLimit ?? '', startsAt: toDateInput(coupon.startsAt), expiresAt: toDateInput(coupon.expiresAt) } : EMPTY_COUPON);
    form.setErrors({});
    setEditing(coupon || 'new');
  };
  const save = async () => {
    const v = form.values;
    const body = {
      code: v.code, description: v.description, type: v.type, value: Number(v.value),
      maxDiscount: v.maxDiscount === '' ? null : Number(v.maxDiscount), minimumOrderAmount: Number(v.minimumOrderAmount) || 0,
      startsAt: v.startsAt ? new Date(`${v.startsAt}T00:00:00`).toISOString() : null, expiresAt: v.expiresAt ? new Date(`${v.expiresAt}T23:59:59`).toISOString() : null,
      usageLimit: v.usageLimit === '' ? null : Number(v.usageLimit), perCustomerLimit: Number(v.perCustomerLimit) || 1, active: v.active
    };
    try {
      if (editing === 'new') await api.post(`/businesses/${ws.businessId}/coupons`, body);
      else await api.patch(`/businesses/${ws.businessId}/coupons/${editing._id}`, body);
      setEditing(null);
      reload();
      toast.success('Coupon saved');
    } catch (err) {
      if (!form.applyServerErrors(err)) toast.fromError(err, 'Could not save coupon');
    }
  };
  const remove = async (coupon) => {
    if (!(await confirm({ title: `Delete ${coupon.code}?`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.delete(`/businesses/${ws.businessId}/coupons/${coupon._id}`);
      reload();
    } catch (err) {
      toast.fromError(err, 'Could not delete');
    }
  };
  const describe = (coupon) => (coupon.type === 'percentage' ? `${coupon.value}% off${coupon.maxDiscount ? ` (max ${ws.money(coupon.maxDiscount)})` : ''}` : `${ws.money(coupon.value)} off`);
  const expired = (coupon) => coupon.expiresAt && new Date(coupon.expiresAt) < new Date();

  return (
    <div>
      <PageHeader title="Coupons" description="Discount codes are validated on the server for every order." actions={<Button variant="primary" icon={Plus} onClick={() => open(null)}>New coupon</Button>} />
      <DataTable
        id="coupons"
        columns={[
          { key: 'code', header: 'Code', mobile: 'title', render: (coupon) => <strong className="mono">{coupon.code}</strong> },
          { key: 'discount', header: 'Discount', render: describe },
          { key: 'minimum', header: 'Minimum', render: (coupon) => (coupon.minimumOrderAmount ? ws.money(coupon.minimumOrderAmount) : '—') },
          { key: 'usage', header: 'Used', align: 'right', render: (coupon) => <span className="tabular">{coupon.usedCount}{coupon.usageLimit ? ` / ${coupon.usageLimit}` : ''}</span> },
          { key: 'expiresAt', header: 'Expires', render: (coupon) => (coupon.expiresAt ? ws.date(coupon.expiresAt) : 'Never') },
          { key: 'status', header: 'Status', render: (coupon) => <Badge tone={!coupon.active ? undefined : expired(coupon) ? 'warning' : 'success'}>{!coupon.active ? 'Inactive' : expired(coupon) ? 'Expired' : 'Active'}</Badge> },
          { key: 'actions', header: '', render: (coupon) => <span className="row row--nowrap"><Button size="sm" onClick={() => open(coupon)}>Edit</Button><Button size="sm" variant="ghost" iconOnly icon={Trash2} onClick={() => remove(coupon)} aria-label={`Delete ${coupon.code}`} /></span> }
        ]}
        rows={data?.items || []}
        meta={data?.meta}
        loading={loading}
        error={error}
        onRetry={reload}
        onPage={setPage}
        empty={<EmptyState icon={TicketPercent} title="No coupons yet" description="Create a code customers can apply at checkout." action={<Button variant="primary" onClick={() => open(null)}>Create coupon</Button>} />}
      />
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} title={editing === 'new' ? 'New coupon' : `Edit ${editing?.code}`} footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        <div className="form-grid">
          <Field label="Code" error={form.errors.code} required><Input {...form.bind('code')} onChange={(event) => form.set('code', event.target.value.toUpperCase())} placeholder="WELCOME10" /></Field>
          <Field label="Type"><Select {...form.bind('type')} options={[{ value: 'percentage', label: 'Percentage' }, { value: 'fixed', label: 'Fixed amount' }]} /></Field>
          <Field label={form.values.type === 'percentage' ? 'Percent off' : 'Amount off'} error={form.errors.value} required><Input type="number" min="0" step="0.01" {...form.bind('value')} /></Field>
          {form.values.type === 'percentage' && <Field label="Maximum discount" error={form.errors.maxDiscount}><Input type="number" min="0" {...form.bind('maxDiscount')} placeholder="No cap" /></Field>}
          <Field label="Minimum order" error={form.errors.minimumOrderAmount}><Input type="number" min="0" {...form.bind('minimumOrderAmount')} /></Field>
          <Field label="Total uses" hint="Empty = unlimited" error={form.errors.usageLimit}><Input type="number" min="1" {...form.bind('usageLimit')} /></Field>
          <Field label="Uses per customer" error={form.errors.perCustomerLimit}><Input type="number" min="1" {...form.bind('perCustomerLimit')} /></Field>
          <Field label="Starts" error={form.errors.startsAt}><Input type="date" {...form.bind('startsAt')} /></Field>
          <Field label="Expires" error={form.errors.expiresAt}><Input type="date" {...form.bind('expiresAt')} /></Field>
          <Field label="Description" className="span-2" hint="Shown to customers when applied."><Input {...form.bind('description')} /></Field>
          <div className="span-2"><Switch checked={form.values.active} onChange={(value) => form.set('active', value)} label="Active" /></div>
        </div>
      </Dialog>
    </div>
  );
}

const EMPTY_PROMOTION = { title: '', subtitle: '', imageUrl: '', couponId: '', startsAt: '', endsAt: '', active: true, sortOrder: 0 };

export function PromotionsPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useQuery((signal) => api.list(`/businesses/${ws.businessId}/promotions`, { limit: 50 }, { signal }), [ws.businessId]);
  const coupons = useQuery((signal) => api.list(`/businesses/${ws.businessId}/coupons`, { limit: 100, active: true }, { signal }), [ws.businessId]);
  const [editing, setEditing] = useState(null);
  const form = useForm(EMPTY_PROMOTION);
  const open = (promotion) => {
    form.setValues(promotion ? { ...EMPTY_PROMOTION, ...promotion, couponId: promotion.couponId || '', startsAt: toDateInput(promotion.startsAt), endsAt: toDateInput(promotion.endsAt) } : EMPTY_PROMOTION);
    form.setErrors({});
    setEditing(promotion || 'new');
  };
  const save = async () => {
    const v = form.values;
    const body = { title: v.title, subtitle: v.subtitle, imageUrl: v.imageUrl, couponId: v.couponId || null, active: v.active, sortOrder: Number(v.sortOrder) || 0, startsAt: v.startsAt ? new Date(`${v.startsAt}T00:00:00`).toISOString() : null, endsAt: v.endsAt ? new Date(`${v.endsAt}T23:59:59`).toISOString() : null };
    try {
      if (editing === 'new') await api.post(`/businesses/${ws.businessId}/promotions`, body);
      else await api.patch(`/businesses/${ws.businessId}/promotions/${editing._id}`, body);
      setEditing(null);
      reload();
      toast.success('Promotion saved');
    } catch (err) {
      if (!form.applyServerErrors(err)) toast.fromError(err, 'Could not save');
    }
  };
  return (
    <div>
      <PageHeader title="Promotions" description="Banners and campaigns shown on your storefront while active." actions={<Button variant="primary" icon={Plus} onClick={() => open(null)}>New promotion</Button>} />
      <DataTable
        id="promotions"
        columns={[
          { key: 'title', header: 'Title', mobile: 'title', render: (promotion) => <span><strong>{promotion.title}</strong>{promotion.subtitle && <span className="subtle" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>{promotion.subtitle}</span>}</span> },
          { key: 'coupon', header: 'Coupon', render: (promotion) => coupons.data?.items?.find((coupon) => coupon._id === promotion.couponId)?.code || '—' },
          { key: 'window', header: 'Runs', render: (promotion) => `${promotion.startsAt ? ws.date(promotion.startsAt) : 'Now'} – ${promotion.endsAt ? ws.date(promotion.endsAt) : 'No end'}` },
          { key: 'active', header: 'Status', render: (promotion) => <Badge tone={promotion.active ? 'success' : undefined}>{promotion.active ? 'Active' : 'Paused'}</Badge> },
          { key: 'actions', header: '', render: (promotion) => <span className="row row--nowrap"><Button size="sm" onClick={() => open(promotion)}>Edit</Button><Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label={`Delete ${promotion.title}`} onClick={async () => { if (await confirm({ title: 'Delete promotion?', confirmLabel: 'Delete', tone: 'danger' })) { await api.delete(`/businesses/${ws.businessId}/promotions/${promotion._id}`).catch((err) => toast.fromError(err)); reload(); } }} /></span> }
        ]}
        rows={data?.items || []}
        loading={loading}
        error={error}
        onRetry={reload}
        empty={<EmptyState icon={Megaphone} title="No promotions" description="Highlight offers and coupons on your storefront." action={<Button variant="primary" onClick={() => open(null)}>Create promotion</Button>} />}
      />
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} title={editing === 'new' ? 'New promotion' : 'Edit promotion'} footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        <div className="form-grid">
          <Field label="Title" className="span-2" error={form.errors.title} required><Input {...form.bind('title')} /></Field>
          <Field label="Subtitle" className="span-2" error={form.errors.subtitle}><Input {...form.bind('subtitle')} /></Field>
          <Field label="Linked coupon"><Select {...form.bind('couponId')} placeholder="None" options={(coupons.data?.items || []).map((coupon) => ({ value: coupon._id, label: coupon.code }))} /></Field>
          <Field label="Sort order"><Input type="number" min="0" {...form.bind('sortOrder')} /></Field>
          <Field label="Starts"><Input type="date" {...form.bind('startsAt')} /></Field>
          <Field label="Ends"><Input type="date" {...form.bind('endsAt')} /></Field>
          <div className="span-2"><Switch checked={form.values.active} onChange={(value) => form.set('active', value)} label="Active" /></div>
        </div>
      </Dialog>
    </div>
  );
}

export function ReviewsPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { type: 'review' });
  const { data, loading, error, reload } = useQuery((signal) => api.list(`/businesses/${ws.businessId}/reviews`, { page: params.page, limit: params.limit, type: params.type || undefined }, { signal }), [params.page, params.type]);
  const [responding, setResponding] = useState(null);
  const [response, setResponse] = useState('');
  const moderate = async (review, body, message) => {
    try {
      await api.patch(`/businesses/${ws.businessId}/reviews/${review._id}`, body);
      toast.success(message);
      reload();
    } catch (err) {
      toast.fromError(err, 'Could not update');
    }
  };
  return (
    <div>
      <PageHeader title="Reviews & reports" description="Product reviews from customers with completed orders, and private customer reports." />
      <div style={{ marginBottom: 16 }}><Tabs label="Type" value={params.type} onChange={(type) => update({ type })} tabs={[{ value: 'review', label: 'Reviews' }, { value: 'report', label: 'Reports' }]} /></div>
      <DataTable
        id={`reviews-${params.type}`}
        columns={[
          { key: 'customer', header: 'Customer', mobile: 'title', render: (review) => <strong>{review.customerId?.name || 'Customer'}</strong> },
          ...(params.type === 'review' ? [{ key: 'product', header: 'Product', render: (review) => review.productId?.name || '—' }, { key: 'rating', header: 'Rating', render: (review) => <span aria-label={`${review.rating} of 5`}>{'★'.repeat(review.rating)}<span className="subtle">{'★'.repeat(5 - review.rating)}</span></span> }] : []),
          { key: 'comment', header: params.type === 'review' ? 'Comment' : 'Message', render: (review) => <span>{review.comment || '—'}{review.response?.text && <span className="subtle" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>↳ {review.response.text}</span>}</span> },
          { key: 'createdAt', header: 'When', render: (review) => formatRelative(review.createdAt) },
          { key: 'status', header: 'Visibility', render: (review) => (review.type === 'review' ? <Badge tone={review.status === 'visible' ? 'success' : undefined}>{review.status === 'visible' ? 'Public' : 'Hidden'}</Badge> : <Badge>Private</Badge>) },
          {
            key: 'actions', header: '',
            render: (review) => ws.can('reviews.moderate') && (
              <span className="row row--nowrap">
                <Button size="sm" icon={Reply} onClick={() => { setResponding(review); setResponse(review.response?.text || ''); }}>Respond</Button>
                {review.type === 'review' && <Button size="sm" variant="ghost" iconOnly icon={review.status === 'visible' ? EyeOff : Eye} aria-label={review.status === 'visible' ? 'Hide review' : 'Show review'} onClick={() => moderate(review, { status: review.status === 'visible' ? 'hidden' : 'visible' }, 'Visibility updated')} />}
              </span>
            )
          }
        ]}
        rows={data?.items || []}
        meta={data?.meta}
        loading={loading}
        error={error}
        onRetry={reload}
        onPage={(page) => update({ page })}
        empty={<EmptyState icon={MessageSquareText} title={params.type === 'review' ? 'No reviews yet' : 'No reports'} />}
      />
      <Dialog open={Boolean(responding)} onClose={() => setResponding(null)} title="Respond" description={responding?.comment} footer={<><Button onClick={() => setResponding(null)}>Cancel</Button><Button variant="primary" onClick={async () => { await moderate(responding, { response }, 'Response saved'); setResponding(null); }}>Save response</Button></>}>
        <Field label="Your response" hint={responding?.type === 'review' ? 'Shown publicly under the review.' : 'Stored with the report.'}><Textarea rows={4} value={response} onChange={(event) => setResponse(event.target.value)} maxLength={1000} /></Field>
      </Dialog>
    </div>
  );
}
