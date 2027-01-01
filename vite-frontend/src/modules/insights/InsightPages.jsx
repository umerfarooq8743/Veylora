import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, Download, FileClock, Printer } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useListParams, useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Field, Input, Segmented, Select } from '../../components/ui/Field';
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/Display';
import { Drawer } from '../../components/ui/Dialog';
import { DataTable } from '../../components/tables/DataTable';
import { AUDIT_ACTION_LABELS } from '../../constants/status';
import { rangePreset, toDateInput, formatRelative } from '../../utils/format';

/** Count columns that make sense added up (money columns always do). */
const SUMMED_COUNTS = ['orders', 'cancelled', 'quantity', 'redemptions'];

export function ReportsPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [report, setReport] = useState(searchParams.get('report') || 'sales');
  const [preset, setPreset] = useState('30d');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const available = useQuery((signal) => api.get(`/businesses/${ws.businessId}/reports`, null, { signal }), [ws.businessId]);
  const range = useMemo(() => (preset === 'custom' && custom.from && custom.to ? { from: new Date(`${custom.from}T00:00:00`), to: new Date(`${custom.to}T23:59:59`) } : rangePreset(preset === 'custom' ? '30d' : preset)), [preset, custom]);
  const params = { from: range.from.toISOString(), to: range.to.toISOString(), branchId: ws.branchId || undefined };
  const result = useQuery((signal) => api.get(`/businesses/${ws.businessId}/reports/${report}`, params, { signal }), [report, params.from, params.to, params.branchId]);

  const choose = (key) => {
    setReport(key);
    setSearchParams({ report: key }, { replace: true });
  };
  const exportCsv = () => api.download(`/businesses/${ws.businessId}/reports/${report}`, { ...params, format: 'csv' }, `${report}-report.csv`).catch((err) => toast.fromError(err, 'Export failed'));
  const format = (column, value) => {
    if (value === null || value === undefined || value === '') return '—';
    if (column.money) return ws.money(value);
    if (/At$|^date$/.test(column.key) && typeof value === 'string' && value.includes('T')) return ws.dateTime(value);
    if (column.key === 'date') return <span className="nowrap">{value}</span>;
    return typeof value === 'number' ? value.toLocaleString() : String(value);
  };
  const total = (column) => {
    if (!column.money && !SUMMED_COUNTS.includes(column.key)) return '';
    return format(column, result.data.rows.reduce((sum, row) => sum + (row[column.key] || 0), 0));
  };

  return (
    <div className="stack">
      <PageHeader title="Reports" description="Built from your live data. Export to CSV (opens in Excel) or print / save as PDF." actions={<><Button icon={Printer} onClick={() => window.print()}>Print</Button><Button variant="primary" icon={Download} onClick={exportCsv}>Export CSV</Button></>} />
      <div className="row no-print">
        <Select value={report} onChange={(event) => choose(event.target.value)} aria-label="Report" style={{ width: 'auto' }} options={(available.data || [{ key: 'sales', label: 'Sales by day' }]).map((item) => ({ value: item.key, label: item.label }))} />
        {!['inventory', 'customers'].includes(report) && (
          <Segmented label="Date range" value={preset} onChange={setPreset} options={[{ value: '7d', label: '7 days' }, { value: '30d', label: '30 days' }, { value: '90d', label: '90 days' }, { value: 'custom', label: 'Custom' }]} />
        )}
        {preset === 'custom' && !['inventory', 'customers'].includes(report) && (
          <div className="row row--nowrap">
            <Input type="date" value={custom.from} max={custom.to || toDateInput(new Date())} onChange={(event) => setCustom({ ...custom, from: event.target.value })} aria-label="From" />
            <Input type="date" value={custom.to} min={custom.from} onChange={(event) => setCustom({ ...custom, to: event.target.value })} aria-label="To" />
          </div>
        )}
      </div>
      {result.error ? <ErrorState error={result.error} onRetry={result.reload} /> : !result.data ? <Skeleton height={320} /> : (
        <Card title={result.data.label} subtitle={!['inventory', 'customers'].includes(report) ? `${ws.date(result.data.range.from)} – ${ws.date(result.data.range.to)}` : 'Current snapshot'} padded={false}>
          {result.data.rows.length === 0 ? <EmptyState icon={BarChart3} title="No data for this period" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr>{result.data.columns.map((column) => <th key={column.key} className={column.money || typeof result.data.rows[0][column.key] === 'number' ? 'col-num' : undefined}>{column.label}</th>)}</tr></thead>
                <tbody>
                  {result.data.rows.map((row, index) => (
                    <tr key={index}>{result.data.columns.map((column) => <td key={column.key} className={column.money || typeof row[column.key] === 'number' ? 'col-num' : undefined}>{format(column, row[column.key])}</td>)}</tr>
                  ))}
                </tbody>
                {result.data.columns.some((column) => column.money) && (
                  <tfoot>
                    <tr>{result.data.columns.map((column, i) => <td key={column.key} className={i === 0 ? undefined : 'col-num'}>{i === 0 ? 'Total' : total(column)}</td>)}</tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/** Shared audit table (used by business and platform audit views). */
export function AuditTable({ endpoint, id, showBusiness = false }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, {});
  const [active, setActive] = useState(null);
  const query = { page: params.page, limit: params.limit, q: params.q || undefined, action: params.action || undefined, resourceType: params.resourceType || undefined };
  const { data, loading, error, reload } = useQuery((signal) => api.list(endpoint, query, { signal }), [endpoint, JSON.stringify(query)]);
  const resourceTypes = ['order', 'product', 'inventory', 'payment', 'settings', 'membership', 'role', 'business', 'user', 'customer', 'coupon', 'branch'];
  return (
    <>
      <DataTable
        id={id}
        columns={[
          { key: 'action', header: 'Action', mobile: 'title', render: (entry) => <span><strong>{AUDIT_ACTION_LABELS[entry.action] || entry.action}</strong> <span className="subtle mono" style={{ fontSize: 11 }}>{entry.action}</span></span> },
          { key: 'actor', header: 'Who', render: (entry) => entry.actorName || entry.actorEmail || 'System' },
          { key: 'resource', header: 'Resource', render: (entry) => <Badge>{entry.resourceType}</Badge> },
          ...(showBusiness ? [{ key: 'businessId', header: 'Business', defaultHidden: true, render: (entry) => <span className="mono subtle">{entry.businessId || '—'}</span> }] : []),
          { key: 'ip', header: 'IP', defaultHidden: true, render: (entry) => <span className="mono">{entry.ip || '—'}</span> },
          { key: 'createdAt', header: 'When', render: (entry) => <span title={new Date(entry.createdAt).toLocaleString()}>{formatRelative(entry.createdAt)}</span> }
        ]}
        rows={data?.items || []}
        meta={data?.meta}
        loading={loading}
        error={error}
        onRetry={reload}
        onPage={(page) => update({ page })}
        search={params.q}
        onSearch={(q) => update({ q })}
        searchPlaceholder="Search by person"
        onRowClick={setActive}
        filters={
          <>
            <Select value={params.resourceType || ''} onChange={(event) => update({ resourceType: event.target.value })} aria-label="Resource type" style={{ width: 'auto' }}>
              <option value="">All resources</option>
              {resourceTypes.map((type) => <option key={type} value={type}>{type}</option>)}
            </Select>
            <Input value={params.action || ''} onChange={(event) => update({ action: event.target.value })} placeholder="Action prefix, e.g. order." aria-label="Action" style={{ width: 200 }} />
          </>
        }
        empty={<EmptyState icon={FileClock} title="No audit entries" />}
      />
      <Drawer open={Boolean(active)} onClose={() => setActive(null)} title={active ? AUDIT_ACTION_LABELS[active.action] || active.action : ''} wide>
        {active && (
          <div className="stack">
            <dl className="kv">
              <dt>Action</dt><dd className="mono">{active.action}</dd>
              <dt>Who</dt><dd>{active.actorName} {active.actorEmail && `(${active.actorEmail})`}</dd>
              <dt>When</dt><dd>{new Date(active.createdAt).toLocaleString()}</dd>
              <dt>Resource</dt><dd>{active.resourceType} {active.resourceId && <span className="mono subtle">{active.resourceId}</span>}</dd>
              <dt>IP address</dt><dd className="mono">{active.ip || '—'}</dd>
            </dl>
            {['before', 'after', 'metadata'].filter((key) => active[key] && Object.keys(active[key]).length).map((key) => (
              <Field key={key} label={key === 'metadata' ? 'Details' : key === 'before' ? 'Before' : 'After'}>
                <pre className="mono" style={{ margin: 0, padding: 12, background: 'var(--surface-2)', borderRadius: 'var(--radius-md)', fontSize: 12, overflowX: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{JSON.stringify(active[key], null, 2)}</pre>
              </Field>
            ))}
            <p className="subtle" style={{ fontSize: 'var(--text-xs)' }}>Audit entries are append-only and cannot be edited or deleted. Passwords and tokens are never recorded.</p>
          </div>
        )}
      </Drawer>
    </>
  );
}

export function AuditLogPage() {
  const ws = useWorkspace();
  return (
    <div>
      <PageHeader title="Audit log" description="A tamper-resistant record of sensitive actions in this business." />
      <AuditTable endpoint={`/businesses/${ws.businessId}/audit-logs`} id="audit" />
    </div>
  );
}
