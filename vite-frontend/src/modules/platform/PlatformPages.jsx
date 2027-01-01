import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, CheckCircle2, ClipboardList, Hourglass, Plus, ShieldCheck, ShieldOff, Store, UserRound, Users, Ban } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast, useConfirm } from '../../app/providers/FeedbackProvider';
import { useListParams, useQuery, useSearchField } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea, useForm, metaOptions } from '../../components/ui/Field';
import { Alert, Badge, Card, EmptyState, ErrorState, PageHeader, PageLoader, StatCard } from '../../components/ui/Display';
import { FormDialog } from '../../components/ui/Dialog';
import { DataTable } from '../../components/tables/DataTable';
import { ColumnChart } from '../../components/charts/Charts';
import { BUSINESS_STATUS_META, USER_STATUS_META } from '../../constants/status';
import { formatDate, formatMoney, formatNumber, formatRelative, sentenceCase } from '../../utils/format';
import { AuditTable } from '../insights/InsightPages';
import { StatusBadge } from '../../components/feedback/StatusBadge';
import { BUSINESS_STATUS, PLATFORM_ROLE, USER_STATUS } from '../../constants/enums';

export function PlatformDashboard() {
  const { data, error, reload } = useQuery((signal) => api.get('/platform/dashboard', null, { signal }), []);
  const integrations = useQuery((signal) => api.get('/platform/integrations', null, { signal }), []);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <PageLoader />;
  const { kpis } = data;
  return (
    <div className="stack stack--lg">
      <PageHeader title="Platform overview" description="All businesses on Veylora · last 30 days" />
      <div className="grid grid--4">
        <StatCard label="Active businesses" icon={Store} value={formatNumber(kpis.activeBusinesses)} hint={`${kpis.newBusinesses} new`} />
        <StatCard label="Orders" icon={ClipboardList} value={formatNumber(kpis.orders)} change={kpis.ordersChange} hint="vs previous period" />
        <StatCard label="Customers ordering" icon={Users} value={formatNumber(kpis.customers)} />
        <StatCard label="Registered users" icon={UserRound} value={formatNumber(kpis.users)} />
      </div>
      {(kpis.pendingBusinesses > 0 || kpis.suspendedBusinesses > 0) && (
        <Alert tone="warning" icon={Hourglass} title="Needs attention">{kpis.pendingBusinesses} business(es) awaiting approval · {kpis.suspendedBusinesses} suspended. <Link to="/platform/businesses?status=pending" className="link">Review</Link></Alert>
      )}
      <div className="grid grid--2">
        <Card title="Orders per day" subtitle="Across all businesses">
          <ColumnChart title="Platform orders per day" data={data.trend.map((point) => ({ x: point.date, y: point.orders }))} formatX={(value, short) => formatDate(`${value}T12:00:00Z`, 'en', short ? { month: 'short', day: 'numeric' } : { dateStyle: 'medium' })} yLabel="Orders" />
        </Card>
        <Card title="Top businesses" subtitle="By orders (revenue shown in each business's currency)" padded={false}>
          {data.topBusinesses.length === 0 ? <div className="card__body subtle">No orders yet.</div> : (
            <ul className="list-plain">
              {data.topBusinesses.map((row) => (
                <li key={row._id} className="data-card" style={{ display: 'flex' }}>
                  <div className="data-card__body">
                    <div className="data-card__title"><span>{row.business?.name}</span><strong className="tabular">{formatMoney(row.revenue, row.currency)}</strong></div>
                    <span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{row.orders} orders · {sentenceCase(row.business?.type)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {integrations.data && (
        <Card title="Integrations">
          <div className="stack stack--sm" style={{ fontSize: 'var(--text-sm)' }}>
            {integrations.data.payments.map((provider) => <div key={provider.key} className="row row--between"><span>Payments · {provider.key} ({provider.methods.join(', ')})</span><Badge tone={provider.configured ? 'success' : 'warning'}>{provider.configured ? 'Configured' : 'Not configured'}</Badge></div>)}
            <div className="row row--between"><span>Email delivery</span><Badge tone={integrations.data.email.deliveryConfigured ? 'success' : 'warning'}>{integrations.data.email.deliveryConfigured ? 'Configured' : 'Not configured (development log only)'}</Badge></div>
          </div>
        </Card>
      )}
    </div>
  );
}

export function PlatformBusinesses() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { sort: '-createdAt' });
  const [search, setSearch] = useSearchField(params.q, (q) => update({ q }));
  const [statusDialog, setStatusDialog] = useState(null);
  const [reason, setReason] = useState('');
  const [creating, setCreating] = useState(false);
  const form = useForm({ name: '', type: 'home_chef', ownerEmail: '' });
  const metadata = useQuery((signal) => api.get('/businesses/metadata', null, { signal }), []);
  const query = { page: params.page, limit: params.limit, q: params.q || undefined, sort: params.sort, status: params.status || undefined, type: params.type || undefined };
  const { data, loading, error, reload } = useQuery((signal) => api.list('/platform/businesses', query, { signal }), [JSON.stringify(query)]);

  const setStatus = async () => {
    try {
      await api.patch(`/platform/businesses/${statusDialog.business._id}/status`, { status: statusDialog.status, reason });
      toast.success(statusDialog.status === BUSINESS_STATUS.ACTIVE ? 'Business activated' : 'Business suspended');
      setStatusDialog(null);
      reload();
    } catch (err) {
      toast.fromError(err, 'Could not change status');
    }
  };
  const create = async () => {
    try {
      await api.post('/platform/businesses', form.values);
      toast.success('Business created');
      setCreating(false);
      reload();
    } catch (err) {
      if (!form.applyServerErrors(err)) toast.fromError(err, 'Could not create business');
    }
  };

  return (
    <div>
      <PageHeader title="Businesses" description="Create, approve, suspend and inspect businesses." actions={<Button variant="primary" icon={Plus} onClick={() => { form.setValues({ name: '', type: 'home_chef', ownerEmail: '' }); setCreating(true); }}>Create business</Button>} />
      <DataTable
        id="platform-businesses"
        columns={[
          { key: 'name', header: 'Business', sortable: true, mobile: 'title', render: (business) => <span><strong>{business.name}</strong><span className="subtle" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>/{business.slug}</span></span> },
          { key: 'type', header: 'Type', render: (business) => sentenceCase(business.type) },
          { key: 'owner', header: 'Owner', render: (business) => business.ownerId?.email || '—' },
          { key: 'status', header: 'Status', sortable: true, render: (business) => <StatusBadge value={business.status} meta={BUSINESS_STATUS_META} /> },
          { key: 'createdAt', header: 'Created', sortable: true, render: (business) => formatRelative(business.createdAt) },
          {
            key: 'actions', header: '',
            render: (business) => (
              <span className="row row--nowrap">
                <Button size="sm" to={`/app/${business._id}`}>Open</Button>
                {business.status !== BUSINESS_STATUS.ACTIVE ? (
                  <Button size="sm" icon={CheckCircle2} onClick={() => { setReason(''); setStatusDialog({ business, status: BUSINESS_STATUS.ACTIVE }); }}>Activate</Button>
                ) : (
                  <Button size="sm" variant="ghost" icon={Ban} onClick={() => { setReason(''); setStatusDialog({ business, status: BUSINESS_STATUS.SUSPENDED }); }}>Suspend</Button>
                )}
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
        search={search}
        onSearch={setSearch}
        sort={params.sort}
        onSort={(sort) => update({ sort })}
        filters={
          <>
            <Select value={params.status || ''} onChange={(event) => update({ status: event.target.value })} aria-label="Status" style={{ width: 'auto' }}>
              <option value="">All statuses</option>
              {metaOptions(BUSINESS_STATUS_META)}
            </Select>
            <Select value={params.type || ''} onChange={(event) => update({ type: event.target.value })} aria-label="Type" style={{ width: 'auto' }}>
              <option value="">All types</option>
              {(metadata.data?.businessTypes || []).map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
            </Select>
          </>
        }
        empty={<EmptyState icon={Building2} title="No businesses" />}
      />
      <FormDialog open={Boolean(statusDialog)} onClose={() => setStatusDialog(null)} title={statusDialog?.status === BUSINESS_STATUS.ACTIVE ? `Activate ${statusDialog?.business.name}?` : `Suspend ${statusDialog?.business.name}?`}
        description={statusDialog?.status === BUSINESS_STATUS.ACTIVE ? 'Members regain access and the storefront becomes visible.' : 'Members lose access immediately and the storefront is hidden. Data is kept.'} onSubmit={setStatus} submitLabel={statusDialog?.status === BUSINESS_STATUS.ACTIVE ? 'Activate' : 'Suspend'} submitVariant={statusDialog?.status === BUSINESS_STATUS.ACTIVE ? 'primary' : 'danger'}>
        <Field label="Reason" hint="Shown to the business owner."><Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} /></Field>
      </FormDialog>
      <FormDialog open={creating} onClose={() => setCreating(false)} title="Create a business" description="The owner must already have a Veylora account." onSubmit={create} submitLabel="Create">
        <div className="stack">
          <Field label="Business name" error={form.errors.name} required><Input {...form.bind('name')} /></Field>
          <Field label="Type"><Select {...form.bind('type')} options={(metadata.data?.businessTypes || []).map((type) => ({ value: type.key, label: type.label }))} /></Field>
          <Field label="Owner email" error={form.errors.ownerEmail} required><Input type="email" {...form.bind('ownerEmail')} /></Field>
        </div>
      </FormDialog>
    </div>
  );
}

export function PlatformUsers() {
  const { user: me } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { sort: '-createdAt' });
  const [search, setSearch] = useSearchField(params.q, (q) => update({ q }));
  const query = { page: params.page, limit: params.limit, q: params.q || undefined, sort: params.sort, status: params.status || undefined, platformRole: params.platformRole || undefined };
  const { data, loading, error, reload } = useQuery((signal) => api.list('/platform/users', query, { signal }), [JSON.stringify(query)]);
  const change = async (user, body, message) => {
    if (!(await confirm({ title: message, confirmLabel: 'Confirm', tone: body.status === USER_STATUS.DISABLED || body.platformRole === PLATFORM_ROLE.SUPER_ADMIN ? 'danger' : 'primary' }))) return;
    try {
      await api.patch(`/platform/users/${user._id}`, body);
      toast.success('User updated');
      reload();
    } catch (err) {
      toast.fromError(err, 'Could not update user');
    }
  };
  return (
    <div>
      <PageHeader title="Users" description="Every account on the platform." />
      <DataTable
        id="platform-users"
        columns={[
          { key: 'name', header: 'User', sortable: true, mobile: 'title', render: (user) => <span><strong>{user.name}</strong><span className="subtle" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>{user.email}</span></span> },
          { key: 'platformRole', header: 'Platform role', render: (user) => (user.platformRole === PLATFORM_ROLE.SUPER_ADMIN ? <Badge tone="accent"><ShieldCheck />Super admin</Badge> : <Badge>User</Badge>) },
          { key: 'businessCount', header: 'Businesses', align: 'right' },
          { key: 'status', header: 'Status', render: (user) => <StatusBadge value={user.status} meta={USER_STATUS_META} /> },
          { key: 'lastLoginAt', header: 'Last sign-in', sortable: true, render: (user) => (user.lastLoginAt ? formatRelative(user.lastLoginAt) : 'Never') },
          {
            key: 'actions', header: '',
            render: (user) => user._id !== me._id && (
              <span className="row row--nowrap">
                {user.status === USER_STATUS.ACTIVE
                  ? <Button size="sm" variant="ghost" icon={Ban} onClick={() => change(user, { status: USER_STATUS.DISABLED }, `Disable ${user.email}? They are signed out everywhere.`)}>Disable</Button>
                  : <Button size="sm" icon={CheckCircle2} onClick={() => change(user, { status: USER_STATUS.ACTIVE }, `Re-enable ${user.email}?`)}>Enable</Button>}
                {user.platformRole === PLATFORM_ROLE.SUPER_ADMIN
                  ? <Button size="sm" variant="ghost" icon={ShieldOff} onClick={() => change(user, { platformRole: PLATFORM_ROLE.USER }, `Remove platform admin from ${user.email}?`)}>Revoke admin</Button>
                  : <Button size="sm" variant="ghost" icon={ShieldCheck} onClick={() => change(user, { platformRole: PLATFORM_ROLE.SUPER_ADMIN }, `Make ${user.email} a platform admin? They get access to every business.`)}>Make admin</Button>}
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
        search={search}
        onSearch={setSearch}
        sort={params.sort}
        onSort={(sort) => update({ sort })}
        filters={
          <>
            <Select value={params.status || ''} onChange={(event) => update({ status: event.target.value })} aria-label="Status" style={{ width: 'auto' }}><option value="">All statuses</option>{metaOptions(USER_STATUS_META)}</Select>
            <Select value={params.platformRole || ''} onChange={(event) => update({ platformRole: event.target.value })} aria-label="Role" style={{ width: 'auto' }}><option value="">All roles</option><option value={PLATFORM_ROLE.SUPER_ADMIN}>Super admins</option><option value={PLATFORM_ROLE.USER}>Users</option></Select>
          </>
        }
        empty={<EmptyState icon={Users} title="No users found" />}
      />
    </div>
  );
}

export function PlatformAudit() {
  return (
    <div>
      <PageHeader title="Platform audit log" description="Sensitive actions across every business, including sign-ins." />
      <AuditTable endpoint="/platform/audit-logs" id="platform-audit" showBusiness />
    </div>
  );
}
