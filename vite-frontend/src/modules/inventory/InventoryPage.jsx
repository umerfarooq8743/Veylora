import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Boxes, History, SlidersHorizontal } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useDebounced, useListParams, useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input, Segmented, Select } from '../../components/ui/Field';
import { Badge, EmptyState, PageHeader, Tabs } from '../../components/ui/Display';
import { Dialog } from '../../components/ui/Dialog';
import { DataTable } from '../../components/tables/DataTable';
import { formatRelative } from '../../utils/format';

const MOVEMENT_LABELS = { adjustment: 'Adjustment', restock: 'Restock', reservation: 'Reserved', release: 'Released', sale: 'Sold', return: 'Returned', initial: 'Initial stock' };

function AdjustDialog({ level, onClose, onDone }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [mode, setMode] = useState('delta');
  const [quantity, setQuantity] = useState('');
  const [threshold, setThreshold] = useState(level.lowStockThreshold ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await api.post(`/businesses/${ws.businessId}/inventory/adjust`, {
        productId: level.productId,
        branchId: level.branchId,
        mode,
        quantity: Number(quantity) || 0,
        reason,
        ...(threshold !== '' ? { lowStockThreshold: Number(threshold) } : {})
      });
      toast.success('Stock updated');
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  };
  const preview = mode === 'set' ? Number(quantity || 0) : level.onHand + Number(quantity || 0);
  return (
    <Dialog open onClose={onClose} title={`Adjust ${level.product.name}`} description={`${level.branch.name} · ${level.onHand} on hand, ${level.reserved} reserved`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={pending} onClick={submit}>Save</Button></>}>
      <div className="stack">
        <Segmented label="Adjustment type" value={mode} onChange={setMode} options={[{ value: 'delta', label: 'Add / remove' }, { value: 'set', label: 'Set exact count' }]} />
        <Field label={mode === 'set' ? 'New on-hand quantity' : 'Change (use a negative number to remove)'} error={error}>
          <Input type="number" value={quantity} onChange={(event) => setQuantity(event.target.value)} autoFocus />
        </Field>
        <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>On hand after: <strong>{preview}</strong> · available: <strong>{preview - level.reserved}</strong></p>
        <Field label="Low-stock alert threshold" hint={`Leave empty to use the business default (${ws.settings?.inventory?.defaultLowStockThreshold}).`}>
          <Input type="number" min="0" value={threshold} onChange={(event) => setThreshold(event.target.value)} />
        </Field>
        <Field label="Reason"><Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Delivery received, damaged, recount…" maxLength={300} /></Field>
      </div>
    </Dialog>
  );
}

export function InventoryPage() {
  const ws = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { sort: 'available', tab: 'levels' });
  const [search, setSearch] = useState(params.q);
  const [adjusting, setAdjusting] = useState(null);
  const debounced = useDebounced(search, 300);
  useEffect(() => {
    if (debounced !== params.q) update({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const branchId = params.branchId || ws.branchId || undefined;
  const levels = useQuery((signal) => api.list(`/businesses/${ws.businessId}/inventory`, { page: params.page, limit: params.limit, q: params.q || undefined, sort: params.sort, lowStock: params.lowStock || undefined, branchId }, { signal }), [params.page, params.q, params.sort, params.lowStock, branchId, params.tab], { enabled: params.tab === 'levels' });
  const movements = useQuery((signal) => api.list(`/businesses/${ws.businessId}/inventory/movements`, { page: params.page, limit: params.limit, branchId, type: params.type || undefined }, { signal }), [params.page, branchId, params.type, params.tab], { enabled: params.tab === 'movements' });

  return (
    <div>
      <PageHeader title="Inventory" description="Stock per branch. Orders reserve stock when placed and deduct it on confirmation." />
      <div style={{ marginBottom: 16 }}>
        <Tabs label="Inventory views" value={params.tab} onChange={(tab) => update({ tab, page: 1 })} tabs={[{ value: 'levels', label: 'Stock levels', icon: Boxes }, { value: 'movements', label: 'Movement history', icon: History }]} />
      </div>
      {params.tab === 'levels' ? (
        <DataTable
          id="inventory"
          columns={[
            { key: 'product', header: 'Product', mobile: 'title', render: (level) => <span><strong>{level.product.name}</strong>{level.product.sku && <span className="subtle"> · {level.product.sku}</span>}</span> },
            { key: 'branch', header: 'Branch', defaultHidden: ws.branches.length <= 1, render: (level) => level.branch.name },
            { key: 'onHand', header: 'On hand', align: 'right', sortable: true, render: (level) => <span className="tabular">{level.onHand}</span> },
            { key: 'reserved', header: 'Reserved', align: 'right', render: (level) => <span className="tabular">{level.reserved}</span> },
            { key: 'available', header: 'Available', align: 'right', sortable: true, render: (level) => <Badge tone={level.isOut ? 'danger' : level.isLow ? 'warning' : 'success'}>{level.available}</Badge> },
            { key: 'threshold', header: 'Alert at', align: 'right', render: (level) => <span className="subtle tabular">{level.threshold}</span> },
            { key: 'actions', header: '', render: (level) => ws.can('inventory.adjust') && <Button size="sm" icon={SlidersHorizontal} onClick={() => setAdjusting(level)}>Adjust</Button> }
          ]}
          rowKey={(level) => level._id}
          rows={levels.data?.items || []}
          meta={levels.data?.meta}
          loading={levels.loading}
          error={levels.error}
          onRetry={levels.reload}
          onPage={(page) => update({ page })}
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search product or SKU"
          sort={params.sort}
          onSort={(sort) => update({ sort })}
          filters={
            <>
              {ws.branches.length > 1 && (
                <Select value={params.branchId || ''} onChange={(event) => update({ branchId: event.target.value })} aria-label="Branch" style={{ width: 'auto' }}>
                  <option value="">{ws.branchId ? 'Selected branch' : 'All branches'}</option>
                  {ws.branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.name}</option>)}
                </Select>
              )}
              <Checkbox checked={params.lowStock === 'true'} onChange={(checked) => update({ lowStock: checked ? 'true' : '' })} label="Low stock only" />
            </>
          }
          empty={<EmptyState icon={Boxes} title="No tracked stock" description={`Turn on "Track stock" for ${ws.labels.products.toLowerCase()} to manage inventory here.`} action={<Button to={`${ws.base}/products`}>Go to {ws.labels.products.toLowerCase()}</Button>} />}
        />
      ) : (
        <DataTable
          id="movements"
          columns={[
            { key: 'product', header: 'Product', mobile: 'title', render: (movement) => <strong>{movement.productId?.name}</strong> },
            { key: 'type', header: 'Type', render: (movement) => <Badge tone={movement.quantity < 0 ? 'warning' : 'success'}>{MOVEMENT_LABELS[movement.type]}</Badge> },
            { key: 'quantity', header: 'Change', align: 'right', render: (movement) => <span className="tabular">{movement.quantity > 0 ? '+' : ''}{movement.quantity} {movement.field === 'reserved' ? 'reserved' : ''}</span> },
            { key: 'after', header: 'On hand after', align: 'right', render: (movement) => <span className="tabular">{movement.onHandAfter ?? '—'}</span> },
            { key: 'branch', header: 'Branch', defaultHidden: ws.branches.length <= 1, render: (movement) => movement.branchId?.name },
            { key: 'reason', header: 'Reason', render: (movement) => movement.reason || (movement.orderId ? 'Order' : '—') },
            { key: 'actor', header: 'By', render: (movement) => movement.actorId?.name || 'System' },
            { key: 'createdAt', header: 'When', render: (movement) => <span title={ws.dateTime(movement.createdAt)}>{formatRelative(movement.createdAt)}</span> }
          ]}
          rows={movements.data?.items || []}
          meta={movements.data?.meta}
          loading={movements.loading}
          error={movements.error}
          onRetry={movements.reload}
          onPage={(page) => update({ page })}
          filters={
            <Select value={params.type || ''} onChange={(event) => update({ type: event.target.value })} aria-label="Movement type" style={{ width: 'auto' }}>
              <option value="">All movements</option>
              {Object.entries(MOVEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          }
          empty={<EmptyState icon={History} title="No stock movements yet" />}
        />
      )}
      {adjusting && <AdjustDialog level={adjusting} onClose={() => setAdjusting(null)} onDone={levels.reload} />}
    </div>
  );
}
