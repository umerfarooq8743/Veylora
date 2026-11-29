import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Ban, CheckCircle2, Mail, Phone, Users, Repeat, Star } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useDebounced, useListParams, useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Field, TagInput, Textarea } from '../../components/ui/Field';
import { Avatar, Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton, StatCard, Tabs } from '../../components/ui/Display';
import { DataTable } from '../../components/tables/DataTable';
import { orderStatusMeta } from '../../constants/status';
import { formatRelative } from '../../utils/format';

export function CustomersPage() {
  const ws = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { sort: '-lastOrderAt' });
  const [search, setSearch] = useState(params.q);
  const debounced = useDebounced(search, 300);
  useEffect(() => {
    if (debounced !== params.q) update({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  const query = { page: params.page, limit: params.limit, q: params.q || undefined, sort: params.sort, segment: params.segment || undefined };
  const { data, loading, error, reload } = useQuery((signal) => api.list(`/businesses/${ws.businessId}/customers`, query, { signal }), [JSON.stringify(query)]);

  return (
    <div>
      <PageHeader title="Customers" description="Everyone who has ordered from this business." />
      <div style={{ marginBottom: 16 }}>
        <Tabs label="Segments" value={params.segment || ''} onChange={(segment) => update({ segment })} tabs={[
          { value: '', label: 'All' }, { value: 'new', label: 'New' }, { value: 'repeat', label: 'Repeat' }, { value: 'inactive', label: 'Inactive 60d+' }, { value: 'blocked', label: 'Blocked' }
        ]} />
      </div>
      <DataTable
        id="customers"
        rowKey={(customer) => customer.customerId}
        columns={[
          { key: 'name', header: 'Customer', sortable: true, mobile: 'title', render: (customer) => <span className="row row--nowrap" style={{ gap: 10 }}><Avatar name={customer.name} size="sm" /><span><strong>{customer.name}</strong><span className="subtle" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>{customer.email}</span></span></span> },
          { key: 'orderCount', header: 'Orders', sortable: true, align: 'right', render: (customer) => <span className="tabular">{customer.orderCount}</span> },
          { key: 'totalSpent', header: 'Total spent', sortable: true, align: 'right', render: (customer) => <strong className="tabular">{ws.money(customer.totalSpent)}</strong> },
          { key: 'aov', header: 'Avg. order', align: 'right', render: (customer) => <span className="tabular">{ws.money(customer.averageOrderValue)}</span> },
          { key: 'lastOrderAt', header: 'Last order', sortable: true, render: (customer) => (customer.lastOrderAt ? formatRelative(customer.lastOrderAt) : '—') },
          { key: 'flags', header: 'Segment', render: (customer) => <span className="row" style={{ gap: 4 }}>{customer.isRepeat && <Badge tone="accent"><Repeat />Repeat</Badge>}{customer.status === 'blocked' && <Badge tone="danger">Blocked</Badge>}{customer.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</span> },
          { key: 'loyaltyPoints', header: 'Points', defaultHidden: !ws.settings?.customers?.loyaltyEnabled, align: 'right' }
        ]}
        rows={data?.items || []}
        meta={data?.meta}
        loading={loading}
        error={error}
        onRetry={reload}
        onPage={(page) => update({ page })}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search name, email or phone"
        sort={params.sort}
        onSort={(sort) => update({ sort })}
        onRowClick={(customer) => navigate(`${ws.base}/customers/${customer.customerId}`)}
        onExport={() => api.download(`/businesses/${ws.businessId}/customers/export`, null, 'customers.csv').catch((err) => toast.fromError(err, 'Export failed'))}
        empty={<EmptyState icon={Users} title="No customers yet" description="Customer profiles are created automatically when someone orders." />}
      />
    </div>
  );
}

export function CustomerDetailPage() {
  const { customerId } = useParams();
  const ws = useWorkspace();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, loading, error, reload, setData } = useQuery((signal) => api.get(`/businesses/${ws.businessId}/customers/${customerId}`, null, { signal }), [customerId]);
  const [note, setNote] = useState('');

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) return <Skeleton height={400} />;
  const canEdit = ws.can('customers.update');
  const save = async (body, message) => {
    try {
      setData(await api.patch(`/businesses/${ws.businessId}/customers/${customerId}`, body));
      toast.success(message);
    } catch (err) {
      toast.fromError(err, 'Could not update customer');
    }
  };

  return (
    <div className="stack">
      <PageHeader
        breadcrumbs={[{ label: 'Customers', to: `${ws.base}/customers` }, { label: data.name }]}
        title={data.name}
        description={<span className="row" style={{ gap: 12 }}>{data.email && <span className="row" style={{ gap: 4 }}><Mail size={14} />{data.email}</span>}{data.phone && <a href={`tel:${data.phone}`} className="row" style={{ gap: 4 }}><Phone size={14} />{data.phone}</a>}</span>}
        actions={canEdit && (data.status === 'blocked'
          ? <Button icon={CheckCircle2} onClick={() => save({ status: 'active' }, 'Customer unblocked')}>Unblock</Button>
          : <Button variant="danger" icon={Ban} onClick={() => save({ status: 'blocked' }, 'Customer blocked')}>Block ordering</Button>)}
      />
      <div className="grid grid--4">
        <StatCard label="Orders" value={data.orderCount} />
        <StatCard label="Total spent" value={ws.money(data.totalSpent)} />
        <StatCard label="Average order" value={ws.money(data.averageOrderValue)} />
        <StatCard label={ws.settings?.customers?.loyaltyEnabled ? 'Loyalty points' : 'Customer since'} value={ws.settings?.customers?.loyaltyEnabled ? data.loyaltyPoints : ws.date(data.firstOrderAt)} icon={ws.settings?.customers?.loyaltyEnabled ? Star : undefined} />
      </div>
      <div className="split">
        <Card title="Order history" padded={false}>
          {data.orders.length === 0 ? <div className="card__body subtle">No orders.</div> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Order</th><th>Date</th><th>Status</th><th className="col-num">Total</th></tr></thead>
                <tbody>
                  {data.orders.map((order) => {
                    const status = orderStatusMeta(order.status, ws.workflow);
                    return (
                      <tr key={order._id} data-clickable="true" onClick={() => navigate(`${ws.base}/orders/${order._id}`)}>
                        <td><strong>{order.orderNumber}</strong></td>
                        <td>{ws.date(order.createdAt)}</td>
                        <td><Badge tone={status.tone} dot>{status.label}</Badge></td>
                        <td className="col-num">{ws.money(order.pricing.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="stack">
          <Card title="Tags">
            {canEdit ? <TagInput value={data.tags} onChange={(tags) => save({ tags }, 'Tags updated')} placeholder="vip, catering…" /> : <div className="row">{data.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div>}
          </Card>
          <Card title="Notes" subtitle="Visible to your team only.">
            <div className="stack">
              {canEdit && (
                <>
                  <Field label="Add a note"><Textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} /></Field>
                  <div><Button size="sm" variant="primary" disabled={!note.trim()} onClick={() => save({ note }, 'Note added').then(() => setNote(''))}>Add note</Button></div>
                </>
              )}
              <ol className="timeline">
                {[...data.notes].reverse().map((entry) => <li key={entry._id}>{entry.text}<small>{entry.by?.name || 'Team'} · {formatRelative(entry.at)}</small></li>)}
              </ol>
              {data.notes.length === 0 && <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>No notes yet.</p>}
            </div>
          </Card>
          {data.reviews.length > 0 && (
            <Card title="Feedback">
              <ul className="list-plain stack stack--sm">
                {data.reviews.map((review) => <li key={review._id} style={{ fontSize: 'var(--text-sm)' }}><Badge tone={review.type === 'report' ? 'danger' : 'accent'}>{review.type === 'report' ? 'Report' : `${review.rating}★ ${review.productId?.name || ''}`}</Badge> {review.comment}</li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
