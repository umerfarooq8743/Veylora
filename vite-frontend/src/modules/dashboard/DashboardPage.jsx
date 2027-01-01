import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Banknote, ClipboardList, Download, LayoutGrid, Plus, Receipt, ShoppingBag, Store, Truck, Users, PackageX, MessageSquareWarning, CreditCard } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useAuth } from '../../app/providers/AuthProvider';
import { GettingStarted } from './GettingStarted';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useLocalStorage, useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Checkbox, Input, Segmented } from '../../components/ui/Field';
import { Badge, Card, EmptyState, ErrorState, Menu, PageLoader, StatCard } from '../../components/ui/Display';
import { AreaChart, BarList, ColumnChart } from '../../components/charts/Charts';
import { rangePreset, toDateInput, formatNumber, formatRelative } from '../../utils/format';
import { orderStatusMeta, AUDIT_ACTION_LABELS } from '../../constants/status';
import { OrderStatusBadge } from '../../components/feedback/StatusBadge';

const WIDGETS = [
  { key: 'revenue', label: 'Revenue trend' },
  { key: 'orders', label: 'Orders per day' },
  { key: 'topProducts', label: 'Top products' },
  { key: 'status', label: 'Order status' },
  { key: 'branches', label: 'Branch performance' },
  { key: 'inventory', label: 'Inventory alerts' },
  { key: 'tasks', label: 'Pending tasks' },
  { key: 'recent', label: 'Recent orders' },
  { key: 'activity', label: 'Recent activity' },
  { key: 'growth', label: 'Customer growth' }
];

function greeting(name) {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return name ? `${part}, ${name.split(' ')[0]}` : part;
}

export function DashboardPage() {
  const ws = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const [preset, setPreset] = useState('30d');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [hidden, setHidden] = useLocalStorage(`veylora.dashboard.${ws.businessId}.hidden`, []);
  const show = (key) => !hidden.includes(key);

  const range = useMemo(() => {
    if (preset === 'custom' && custom.from && custom.to) return { from: new Date(`${custom.from}T00:00:00`), to: new Date(`${custom.to}T23:59:59`) };
    return rangePreset(preset === 'custom' ? '30d' : preset);
  }, [preset, custom]);

  const { data, loading, error, reload } = useQuery(
    (signal) => api.get(`/businesses/${ws.businessId}/analytics/dashboard`, { from: range.from.toISOString(), to: range.to.toISOString(), branchId: ws.branchId || undefined }, { signal }),
    [ws.businessId, range.from.getTime(), range.to.getTime(), ws.branchId]
  );

  const formatDay = (value, short) => ws.date(`${value}T12:00:00`, short ? { month: 'short', day: 'numeric' } : { dateStyle: 'medium' });
  const exportSales = async () => {
    try {
      await api.download(`/businesses/${ws.businessId}/reports/sales`, { format: 'csv', from: range.from.toISOString(), to: range.to.toISOString(), branchId: ws.branchId || undefined }, 'sales.csv');
    } catch (err) {
      toast.fromError(err, 'Export failed');
    }
  };

  const branchName = ws.branchId ? ws.branches.find((branch) => branch._id === ws.branchId)?.name : 'All branches';
  const tasks = data?.tasks;
  const header = (
    <section className="welcome" aria-labelledby="welcome-title">
      <div className="welcome__row">
        <div style={{ minWidth: 0 }}>
          <div className="welcome__eyebrow">{ws.date(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })} · {branchName}</div>
          <h1 id="welcome-title" className="welcome__title">{greeting(user?.name)}</h1>
          <p className="welcome__text">Here's how {ws.business.name} is doing.</p>
          {tasks && (
            <div className="welcome__chips">
              {ws.can('orders.read') && tasks.pendingOrders > 0 && <Link className="welcome__chip" to={`${ws.base}/orders?status=pending`}><ClipboardList aria-hidden="true" />{tasks.pendingOrders} awaiting confirmation</Link>}
              {ws.can('orders.read') && tasks.readyOrders > 0 && <Link className="welcome__chip" to={`${ws.base}/orders?status=ready`}><ShoppingBag aria-hidden="true" />{tasks.readyOrders} ready</Link>}
              {ws.hasModule('inventory') && ws.can('inventory.read') && data.inventoryAlerts.length > 0 && <Link className="welcome__chip" to={`${ws.base}/inventory?lowStock=true`}><AlertTriangle aria-hidden="true" />{data.inventoryAlerts.length} low on stock</Link>}
            </div>
          )}
        </div>
        <div className="welcome__actions">
          {ws.can('products.create') && <Button className="btn--white" variant="secondary" icon={Plus} to={`${ws.base}/products/new`}>New {ws.labels.product.toLowerCase()}</Button>}
          <Button className="btn--glass" variant="secondary" icon={Store} to={`/store/${ws.business.slug}`}>Storefront</Button>
          <Menu label="Customize dashboard" trigger={({ toggle, props }) => <Button className="btn--glass" variant="secondary" iconOnly icon={LayoutGrid} onClick={toggle} aria-label="Choose widgets" {...props} />}>
            <div className="menu__label">Show widgets</div>
            {WIDGETS.map((widget) => (
              <div key={widget.key} className="menu__item" onClick={(event) => event.stopPropagation()}>
                <Checkbox checked={show(widget.key)} onChange={(checked) => setHidden(checked ? hidden.filter((key) => key !== widget.key) : [...hidden, widget.key])} label={widget.label} />
              </div>
            ))}
          </Menu>
          {ws.can('reports.read') && <Button className="btn--glass" variant="secondary" iconOnly icon={Download} onClick={exportSales} aria-label="Export sales CSV" />}
        </div>
      </div>
    </section>
  );

  const filters = (
    <div className="row" style={{ margin: 'var(--space-5) 0' }}>
      <Segmented label="Date range" value={preset} onChange={setPreset} options={[
        { value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }, { value: '7d', label: '7 days' }, { value: '30d', label: '30 days' }, { value: '90d', label: '90 days' }, { value: 'custom', label: 'Custom' }
      ]} />
      {preset === 'custom' && (
        <div className="row row--nowrap">
          <Input type="date" value={custom.from} max={custom.to || toDateInput(new Date())} onChange={(event) => setCustom({ ...custom, from: event.target.value })} aria-label="From date" />
          <span className="subtle">to</span>
          <Input type="date" value={custom.to} min={custom.from} max={toDateInput(new Date())} onChange={(event) => setCustom({ ...custom, to: event.target.value })} aria-label="To date" />
        </div>
      )}
    </div>
  );

  if (error) return <>{header}<ErrorState error={error} onRetry={reload} /></>;
  if (!data) return <>{header}{filters}<PageLoader /></>;

  const { kpis, trend } = data;
  const money = (value) => ws.money(value);
  const hasOrders = kpis.orders > 0;

  return (
    <div className="stack stack--lg" style={{ opacity: loading ? 0.65 : 1, transition: 'opacity 160ms' }}>
      <div>{header}{filters}</div>

      <div className="stat-strip">
        <StatCard label="Revenue" icon={Banknote} value={money(kpis.revenue)} change={kpis.changes.revenue} hint="vs previous period" trend={trend.map((point) => point.revenue)} tone="brand" />
        <StatCard label="Orders" icon={ClipboardList} value={formatNumber(kpis.orders)} change={kpis.changes.orders} hint={`${kpis.completed} completed · ${kpis.cancelled} cancelled`} trend={trend.map((point) => point.orders)} tone="accent" />
        <StatCard label="Customers" icon={Users} value={formatNumber(kpis.customers)} change={kpis.changes.customers} hint={`${kpis.newCustomers} new`} trend={trend.map((point) => point.newCustomers)} tone="teal" />
        <StatCard label="Average order" icon={Receipt} value={money(kpis.averageOrderValue)} change={kpis.changes.averageOrderValue} hint="excludes cancelled" tone="rose" />
      </div>

      <GettingStarted hasOrders={hasOrders || data.recentOrders.length > 0} />

      {!hasOrders && (
        <Card>
          <EmptyState icon={ShoppingBag} title="No orders in this period" description="Once customers place orders, revenue, trends and top products appear here — all calculated from your real data." action={<Button variant="primary" to={`/store/${ws.business.slug}`}>View your storefront</Button>} />
        </Card>
      )}

      {hasOrders && (show('revenue') || show('orders')) && (
        <div className="grid grid--2">
          {show('revenue') && <Card title="Revenue" subtitle="Excludes cancelled orders"><AreaChart title="Revenue per day" data={trend.map((point) => ({ x: point.date, y: point.revenue }))} formatX={formatDay} formatY={money} xLabel="Date" yLabel="Revenue" /></Card>}
          {show('orders') && <Card title="Orders" subtitle="All orders placed per day"><ColumnChart title="Orders per day" data={trend.map((point) => ({ x: point.date, y: point.orders }))} formatX={formatDay} xLabel="Date" yLabel="Orders" /></Card>}
        </div>
      )}

      <div className="grid grid--widgets">
        {show('tasks') && (
          <Card title="Pending tasks">
            <ul className="list-plain stack stack--sm">
              {[
                { key: 'pendingOrders', label: 'Orders awaiting confirmation', icon: ClipboardList, to: 'orders?status=pending', show: ws.can('orders.read') },
                { key: 'readyOrders', label: 'Orders ready', icon: ShoppingBag, to: 'orders?status=ready', show: ws.can('orders.read') },
                { key: 'unassignedDeliveries', label: 'Unassigned deliveries', icon: Truck, to: 'orders?fulfillmentType=delivery', show: ws.can('delivery.manage') || ws.can('orders.edit') },
                { key: 'pendingPayments', label: 'Payments to reconcile', icon: CreditCard, to: 'payments?status=pending', show: ws.can('payments.read') && ws.hasModule('payments') },
                { key: 'openReports', label: 'Customer reports', icon: MessageSquareWarning, to: 'reviews?type=report', show: ws.can('reviews.read') && ws.hasModule('reviews') }
              ].filter((task) => task.show).map((task) => (
                <li key={task.key}>
                  <Link to={`${ws.base}/${task.to}`} className="row row--between row--nowrap" style={{ padding: '8px 0' }}>
                    <span className="row row--nowrap" style={{ gap: 10 }}><task.icon size={16} className="subtle" />{task.label}</span>
                    <Badge tone={data.tasks[task.key] > 0 ? 'warning' : undefined}>{data.tasks[task.key]}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {show('topProducts') && (
          <Card title="Top products" subtitle="By revenue">
            <BarList items={data.topProducts.map((product) => ({ key: product.productId, label: `${product.name} · ${product.quantity} sold`, value: product.revenue }))} formatValue={money} />
          </Card>
        )}
        {show('status') && (
          <Card title="Order status" subtitle="Orders in this period">
            <BarList items={Object.entries(data.statusBreakdown).map(([status, count]) => ({ key: status, label: orderStatusMeta(status, ws.workflow).label, value: count }))} formatValue={(value) => formatNumber(value)} />
          </Card>
        )}
        {show('branches') && ws.branches.length > 1 && (
          <Card title="Branch performance" subtitle="Revenue by branch">
            <BarList items={data.branches.map((branch) => ({ key: branch.branchId, label: `${branch.name} · ${branch.orders} orders`, value: branch.revenue }))} formatValue={money} />
          </Card>
        )}
        {show('inventory') && ws.hasModule('inventory') && ws.can('inventory.read') && (
          <Card title="Inventory alerts" actions={<Button size="sm" variant="ghost" to={`${ws.base}/inventory?lowStock=true`}>View all</Button>}>
            {data.inventoryAlerts.length === 0 ? <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>All tracked items are above their low-stock thresholds.</p> : (
              <ul className="list-plain stack stack--sm">
                {data.inventoryAlerts.map((alert) => (
                  <li key={alert._id} className="row row--between row--nowrap" style={{ fontSize: 'var(--text-sm)' }}>
                    <span className="row row--nowrap" style={{ gap: 8, minWidth: 0 }}>{alert.available <= 0 ? <PackageX size={16} color="var(--danger)" /> : <AlertTriangle size={16} color="var(--warning)" />}<span className="truncate">{alert.name}</span></span>
                    <Badge tone={alert.available <= 0 ? 'danger' : 'warning'}>{Math.max(0, alert.available)} left</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {show('growth') && hasOrders && (
          <Card title="Customer growth" subtitle="First-time customers per day">
            <ColumnChart title="New customers per day" height={180} data={trend.map((point) => ({ x: point.date, y: point.newCustomers }))} formatX={formatDay} xLabel="Date" yLabel="New customers" />
          </Card>
        )}
      </div>

      <div className="grid grid--2">
        {show('recent') && ws.can('orders.read') && (
          <Card title="Recent orders" padded={false} actions={<Button size="sm" variant="ghost" to={`${ws.base}/orders`}>View all</Button>}>
            {data.recentOrders.length === 0 ? <div className="card__body subtle">No orders yet.</div> : (
              <ul className="list-plain">
                {data.recentOrders.map((order) => {
                  return (
                    <li key={order._id}>
                      <Link to={`${ws.base}/orders/${order._id}`} className="data-card" style={{ display: 'flex' }}>
                        <div className="data-card__body">
                          <div className="data-card__title"><span>{order.orderNumber} · {order.customer?.name}</span><strong className="tabular">{money(order.pricing.total)}</strong></div>
                          <div className="data-card__row"><span>{formatRelative(order.createdAt)}</span><OrderStatusBadge status={order.status} workflow={ws.workflow} /></div>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
        {show('activity') && ws.can('audit.read') && (
          <Card title="Recent activity" actions={<Button size="sm" variant="ghost" to={`${ws.base}/audit`}>Audit log</Button>}>
            {data.activity.length === 0 ? <p className="subtle">No activity yet.</p> : (
              <ol className="timeline">
                {data.activity.map((entry) => (
                  <li key={entry._id}><strong>{AUDIT_ACTION_LABELS[entry.action] || entry.action}</strong><small>{entry.actorName || 'System'} · {formatRelative(entry.createdAt)}</small></li>
                ))}
              </ol>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
