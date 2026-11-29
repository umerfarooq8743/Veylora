import { Fragment, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Archive, Copy, FileUp, ImageOff, ImagePlus, MoreHorizontal, Package, Plus, Star, Trash2, Upload, X, Eye, EyeOff, FolderTree } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useToast, useConfirm } from '../../app/providers/FeedbackProvider';
import { useDebounced, useListParams, useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input, Select, Switch, TagInput, Textarea, useForm } from '../../components/ui/Field';
import { Alert, Badge, Card, EmptyState, ErrorState, Menu, MenuItem, PageHeader, Skeleton } from '../../components/ui/Display';
import { Dialog } from '../../components/ui/Dialog';
import { DataTable } from '../../components/tables/DataTable';
import { PRODUCT_STATUS } from '../../constants/status';
import { assetUrl } from '../../utils/format';

function ImportDialog({ onClose, onDone }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(false);

  const upload = async (file) => {
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) return toast.error('Choose a .csv file');
    if (file.size > 2 * 1024 * 1024) return toast.error('The file is larger than 2 MB');
    setPending(true);
    try {
      setPreview(await api.upload(`/businesses/${ws.businessId}/products/import/preview`, file));
    } catch (error) {
      toast.fromError(error, 'Could not read the file');
    } finally {
      setPending(false);
    }
  };
  const commit = async () => {
    setPending(true);
    try {
      setResult(await api.post(`/businesses/${ws.businessId}/products/import/commit`, { rows: preview.rows.filter((row) => row.valid).map((row) => row.data) }));
      onDone();
    } catch (error) {
      toast.fromError(error, 'Import failed');
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open onClose={onClose} size="lg" title={`Import ${ws.labels.products.toLowerCase()}`} description="Columns: name, price (required) and optionally description, category, sku, status, available, featured, tags (separated by ;), trackInventory, stock."
      footer={result ? <Button variant="primary" onClick={onClose}>Done</Button> : preview ? <><Button onClick={() => setPreview(null)}>Choose another file</Button><Button variant="primary" loading={pending} disabled={!preview.summary.valid} onClick={commit}>Import {preview.summary.valid} valid row{preview.summary.valid === 1 ? '' : 's'}</Button></> : null}>
      {result ? (
        <Alert tone={result.failed ? 'warning' : 'success'} title="Import finished">
          {result.created} created · {result.updated} updated · {result.failed} failed
          {result.errors?.slice(0, 10).map((error) => <div key={error.row}>Row {error.row}: {error.errors.join('; ')}</div>)}
        </Alert>
      ) : !preview ? (
        <label className="empty card" style={{ cursor: 'pointer', borderStyle: 'dashed' }}>
          <div className="empty__icon"><FileUp /></div>
          <strong>{pending ? 'Reading file…' : 'Choose a CSV file'}</strong>
          <span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>Up to 1,000 rows · 2 MB. Rows are validated before anything is saved. Existing SKUs are updated.</span>
          <input type="file" accept=".csv,text/csv" hidden onChange={(event) => upload(event.target.files?.[0])} />
        </label>
      ) : (
        <div className="stack">
          <div className="row">
            <Badge tone="success">{preview.summary.valid} valid</Badge>
            {preview.summary.invalid > 0 && <Badge tone="danger">{preview.summary.invalid} with errors</Badge>}
            <Badge>{preview.summary.creates} new</Badge>
            <Badge>{preview.summary.updates} updates</Badge>
          </div>
          <div className="table-wrap" style={{ maxHeight: 360, border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
            <table className="table">
              <thead><tr><th>Row</th><th>Name</th><th className="col-num">Price</th><th>Category</th><th>Result</th></tr></thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.row}>
                    <td>{row.row}</td>
                    <td>{row.data.name || '—'}</td>
                    <td className="col-num">{row.data.price ?? '—'}</td>
                    <td>{row.data.category || '—'}{row.createsCategory && <Badge tone="info">new</Badge>}</td>
                    <td>{row.valid ? <Badge tone="success">{row.action}</Badge> : <span style={{ color: 'var(--danger)', fontSize: 'var(--text-xs)' }}>{row.errors.join('; ')}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function ProductsPage() {
  const ws = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { sort: '-createdAt' });
  const [search, setSearch] = useState(params.q);
  const [selected, setSelected] = useState([]);
  const [importing, setImporting] = useState(false);
  const debounced = useDebounced(search, 300);
  useEffect(() => {
    if (debounced !== params.q) update({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const categories = useQuery((signal) => api.list(`/businesses/${ws.businessId}/categories`, { limit: 100 }, { signal }), [ws.businessId]);
  const query = { page: params.page, limit: params.limit, q: params.q || undefined, sort: params.sort, status: params.status || undefined, categoryId: params.categoryId || undefined, mine: params.mine || undefined };
  const { data, loading, error, reload } = useQuery((signal) => api.list(`/businesses/${ws.businessId}/products`, query, { signal }), [JSON.stringify(query)]);

  const bulk = async (action) => {
    if (action === 'delete' && !(await confirm({ title: `Delete ${selected.length} item(s)?`, description: 'They are removed from the catalog. Past orders keep their details.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      const result = await api.post(`/businesses/${ws.businessId}/products/bulk`, { ids: selected, action });
      toast.success(`${result.updated} updated`, result.skipped ? `${result.skipped} skipped (not permitted or unchanged)` : undefined);
      setSelected([]);
      reload();
    } catch (err) {
      toast.fromError(err, 'Bulk action failed');
    }
  };
  const duplicate = async (product) => {
    try {
      const copy = await api.post(`/businesses/${ws.businessId}/products/${product._id}/duplicate`);
      toast.success('Duplicated as draft');
      navigate(`${ws.base}/products/${copy._id}`);
    } catch (err) {
      toast.fromError(err, 'Could not duplicate');
    }
  };
  const canBulkEdit = ws.canAny('products.update', 'products.update_own');
  const label = ws.labels.products;

  return (
    <div>
      <PageHeader
        title={label}
        description={`Manage your ${label.toLowerCase()}, prices and availability.`}
        actions={
          <>
            {ws.can('products.import') && <Button icon={Upload} onClick={() => setImporting(true)}>Import</Button>}
            {ws.can('products.create') && <Button variant="primary" icon={Plus} to={`${ws.base}/products/new`}>New {ws.labels.product.toLowerCase()}</Button>}
          </>
        }
      />
      <DataTable
        id="products"
        selectable={canBulkEdit}
        selected={selected}
        onSelect={setSelected}
        bulkActions={
          <>
            <Button size="sm" icon={Eye} onClick={() => bulk('publish')}>Publish</Button>
            <Button size="sm" icon={EyeOff} onClick={() => bulk('unpublish')}>Unpublish</Button>
            <Button size="sm" icon={Star} onClick={() => bulk('feature')}>Feature</Button>
            <Button size="sm" onClick={() => bulk('make_unavailable')}>Mark unavailable</Button>
            <Button size="sm" icon={Archive} onClick={() => bulk('archive')}>Archive</Button>
            {ws.canAny('products.delete', 'products.delete_own') && <Button size="sm" variant="danger" icon={Trash2} onClick={() => bulk('delete')}>Delete</Button>}
          </>
        }
        columns={[
          {
            key: 'name', header: 'Name', sortable: true, mobile: 'title',
            render: (product) => (
              <span className="row row--nowrap" style={{ gap: 10 }}>
                <span style={{ width: 36, height: 36, borderRadius: 8, overflow: 'hidden', background: 'var(--surface-2)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                  {product.images?.[0] ? <img src={assetUrl(product.images[0].url)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <ImageOff size={16} className="subtle" />}
                </span>
                <span style={{ minWidth: 0 }}>
                  <strong className="truncate" style={{ display: 'block' }}>{product.name}</strong>
                  <span className="subtle" style={{ fontSize: 'var(--text-xs)' }}>{product.categoryId?.name || 'Uncategorized'}{product.featured ? ' · ★ Featured' : ''}</span>
                </span>
              </span>
            )
          },
          { key: 'status', header: 'Status', render: (product) => <span className="row" style={{ gap: 4 }}><Badge tone={PRODUCT_STATUS[product.status]?.tone}>{PRODUCT_STATUS[product.status]?.label}</Badge>{!product.available && <Badge tone="warning">Unavailable</Badge>}</span> },
          { key: 'price', header: 'Price', sortable: true, align: 'right', render: (product) => <span className="tabular">{ws.money(product.price)}{product.variants?.length ? ` +${product.variants.length} variants` : ''}</span> },
          { key: 'stock', header: 'Stock', align: 'right', render: (product) => (product.trackInventory ? <Badge tone={(product.stock?.available ?? 0) <= 0 ? 'danger' : undefined}>{product.stock?.available ?? 0}</Badge> : <span className="subtle">Not tracked</span>) },
          { key: 'soldCount', header: 'Sold', sortable: true, align: 'right', render: (product) => <span className="tabular">{product.soldCount || 0}</span> },
          { key: 'rating', header: 'Rating', defaultHidden: true, render: (product) => (product.rating?.count ? `${product.rating.average} (${product.rating.count})` : '—') },
          { key: 'createdBy', header: 'Created by', defaultHidden: true, render: (product) => product.createdBy?.name || '—' },
          {
            key: 'actions', header: '', hideable: false,
            render: (product) => (
              <Menu label={`Actions for ${product.name}`} trigger={({ toggle, props }) => <Button size="sm" variant="ghost" iconOnly icon={MoreHorizontal} onClick={toggle} aria-label={`Actions for ${product.name}`} {...props} />}>
                <MenuItem to={`${ws.base}/products/${product._id}`}>Edit</MenuItem>
                {ws.can('products.create') && <MenuItem icon={Copy} onClick={() => duplicate(product)}>Duplicate</MenuItem>}
                <MenuItem icon={Eye} to={`/store/${ws.business.slug}`}>View in store</MenuItem>
              </Menu>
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
        searchPlaceholder={`Search ${label.toLowerCase()} or SKU`}
        sort={params.sort}
        onSort={(sort) => update({ sort })}
        onRowClick={(product) => navigate(`${ws.base}/products/${product._id}`)}
        onExport={ws.can('products.import') ? () => api.download(`/businesses/${ws.businessId}/products/export`, null, 'products.csv').catch((err) => toast.fromError(err, 'Export failed')) : undefined}
        filters={
          <>
            <Select value={params.status || ''} onChange={(event) => update({ status: event.target.value })} aria-label="Status" style={{ width: 'auto' }}>
              <option value="">Active statuses</option><option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option>
            </Select>
            <Select value={params.categoryId || ''} onChange={(event) => update({ categoryId: event.target.value })} aria-label="Category" style={{ width: 'auto' }}>
              <option value="">All categories</option>
              {(categories.data?.items || []).map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
            </Select>
            {ws.can('products.update_own') && !ws.can('products.update') && <Checkbox checked={params.mine === 'true'} onChange={(checked) => update({ mine: checked ? 'true' : '' })} label="Only mine" />}
          </>
        }
        empty={<EmptyState icon={Package} title={params.q ? 'No matches' : `No ${label.toLowerCase()} yet`} description={params.q ? 'Try a different search.' : `Add your first ${ws.labels.product.toLowerCase()} to start selling.`} action={ws.can('products.create') && !params.q ? <Button variant="primary" icon={Plus} to={`${ws.base}/products/new`}>New {ws.labels.product.toLowerCase()}</Button> : null} />}
      />
      {importing && <ImportDialog onClose={() => setImporting(false)} onDone={reload} />}
    </div>
  );
}

const EMPTY_PRODUCT = {
  name: '', description: '', categoryId: '', price: '', compareAtPrice: '', sku: '', status: 'draft', available: true, featured: false, tags: [],
  attributes: {}, customFields: {}, variants: [], optionGroups: [], images: [], trackInventory: undefined, initialStock: '', lowStockThreshold: '',
  availability: { days: [], startTime: '', endTime: '' }
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function ProductFormPage() {
  const { productId } = useParams();
  const isNew = !productId;
  const ws = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const form = useForm(EMPTY_PRODUCT);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const categories = useQuery((signal) => api.list(`/businesses/${ws.businessId}/categories`, { limit: 100 }, { signal }), [ws.businessId]);
  const existing = useQuery((signal) => api.get(`/businesses/${ws.businessId}/products/${productId}`, null, { signal }), [productId], { enabled: !isNew });
  const customFields = ws.settings?.advanced?.customFields || [];
  const attributes = ws.typeConfig?.attributes || [];

  useEffect(() => {
    if (existing.data) {
      const p = existing.data;
      form.setValues({
        ...EMPTY_PRODUCT,
        ...p,
        categoryId: p.categoryId?._id || '',
        compareAtPrice: p.compareAtPrice ?? '',
        availability: { days: p.availability?.days || [], startTime: p.availability?.startTime || '', endTime: p.availability?.endTime || '' }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  const v = form.values;
  const createdByOther = !isNew && existing.data?.createdBy && !ws.can('products.update');
  const readOnly = !isNew && !ws.can('products.update') && !(ws.can('products.update_own') && !createdByOther);

  const uploadImage = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const result = await api.upload(`/businesses/${ws.businessId}/uploads`, file, { purpose: 'product' });
      form.set('images', [...v.images, { url: result.url, alt: v.name }]);
    } catch (error) {
      toast.fromError(error, 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setPending(true);
    const numeric = (value) => (value === '' || value === null || value === undefined ? undefined : Number(value));
    const body = {
      name: v.name,
      description: v.description,
      categoryId: v.categoryId || null,
      price: Number(v.price),
      compareAtPrice: numeric(v.compareAtPrice) ?? null,
      sku: v.sku,
      status: v.status,
      available: v.available,
      featured: v.featured,
      tags: v.tags,
      attributes: v.attributes,
      customFields: v.customFields,
      images: v.images.map(({ url, alt }) => ({ url, alt: alt || '' })),
      variants: v.variants.map(({ _id, name, sku, price, active }) => ({ ...(_id ? { _id } : {}), name, sku: sku || '', price: Number(price), active: active !== false })),
      optionGroups: v.optionGroups.map(({ _id, name, required, maxSelect, options }) => ({ ...(_id ? { _id } : {}), name, required: Boolean(required), maxSelect: Number(maxSelect) || 1, options: options.map((option) => ({ ...(option._id ? { _id: option._id } : {}), name: option.name, priceDelta: Number(option.priceDelta) || 0 })) })),
      availability: { days: v.availability.days, startTime: v.availability.startTime || null, endTime: v.availability.endTime || null },
      ...(v.trackInventory !== undefined ? { trackInventory: v.trackInventory } : {})
    };
    if (isNew) {
      if (numeric(v.initialStock) !== undefined) body.initialStock = numeric(v.initialStock);
      if (numeric(v.lowStockThreshold) !== undefined) body.lowStockThreshold = numeric(v.lowStockThreshold);
    }
    try {
      const saved = isNew ? await api.post(`/businesses/${ws.businessId}/products`, body) : await api.patch(`/businesses/${ws.businessId}/products/${productId}`, body);
      toast.success(isNew ? `${ws.labels.product} created` : 'Changes saved');
      if (isNew) navigate(`${ws.base}/products/${saved._id}`, { replace: true });
      else existing.reload();
    } catch (error) {
      if (!form.applyServerErrors(error)) toast.fromError(error, 'Could not save');
      else toast.error('Fix the highlighted fields');
    } finally {
      setPending(false);
    }
  };

  const remove = async () => {
    if (!(await confirm({ title: `Delete ${v.name}?`, description: 'It will be removed from your catalog. Past orders keep their details.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.delete(`/businesses/${ws.businessId}/products/${productId}`);
      toast.success('Deleted');
      navigate(`${ws.base}/products`, { replace: true });
    } catch (error) {
      toast.fromError(error, 'Could not delete');
    }
  };

  if (!isNew && existing.error) return <ErrorState error={existing.error} onRetry={existing.reload} />;
  if (!isNew && !existing.data) return <Skeleton height={500} />;

  const setVariant = (index, patch) => form.set('variants', v.variants.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const setGroup = (index, patch) => form.set('optionGroups', v.optionGroups.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const trackInventory = v.trackInventory ?? ws.typeConfig?.trackInventoryByDefault ?? false;

  return (
    <form onSubmit={submit}>
      <PageHeader
        breadcrumbs={[{ label: ws.labels.products, to: `${ws.base}/products` }, { label: isNew ? 'New' : v.name || 'Edit' }]}
        title={isNew ? `New ${ws.labels.product.toLowerCase()}` : v.name}
        actions={
          <>
            {!isNew && ws.canAny('products.delete', 'products.delete_own') && !readOnly && <Button variant="ghost" icon={Trash2} onClick={remove}>Delete</Button>}
            {!readOnly && <Button type="submit" variant="primary" loading={pending}>{isNew ? 'Create' : 'Save changes'}</Button>}
          </>
        }
      />
      {readOnly && <div style={{ marginBottom: 16 }}><Alert tone="info">You can view this item but only its creator or a manager can edit it.</Alert></div>}
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="split">
          <div className="stack">
            <Card title="Details">
              <div className="form-grid">
                <Field label="Name" error={form.errors.name} required className="span-2"><Input {...form.bind('name')} /></Field>
                <Field label="Description" error={form.errors.description} className="span-2"><Textarea rows={4} {...form.bind('description')} /></Field>
                <Field label="Price" error={form.errors.price} required><Input type="number" min="0" step="0.01" inputMode="decimal" {...form.bind('price')} /></Field>
                <Field label="Compare-at price" hint="Shown struck through when higher than the price." error={form.errors.compareAtPrice}><Input type="number" min="0" step="0.01" {...form.bind('compareAtPrice')} /></Field>
                <Field label={ws.labels.category} error={form.errors.categoryId}>
                  <Select {...form.bind('categoryId')} placeholder="Uncategorized">
                    {(categories.data?.items || []).map((category) => <option key={category._id} value={category._id}>{category.parentId ? '— ' : ''}{category.name}</option>)}
                  </Select>
                </Field>
                <Field label="SKU" error={form.errors.sku}><Input {...form.bind('sku')} /></Field>
                <Field label="Tags" className="span-2"><TagInput value={v.tags} onChange={(tags) => form.set('tags', tags)} /></Field>
              </div>
            </Card>

            <Card title="Images" subtitle="PNG, JPEG, WebP or GIF up to 5 MB.">
              <div className="row">
                {v.images.map((image, index) => (
                  <div key={image.url} style={{ position: 'relative', width: 96, height: 96, borderRadius: 'var(--radius-md)', overflow: 'hidden', border: '1px solid var(--border)' }}>
                    <img src={assetUrl(image.url)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    <button type="button" className="btn btn--secondary btn--icon btn--sm" style={{ position: 'absolute', top: 4, right: 4 }} onClick={() => form.set('images', v.images.filter((_, i) => i !== index))} aria-label="Remove image"><X /></button>
                    {index === 0 && <Badge className="" tone="accent">Cover</Badge>}
                  </div>
                ))}
                {v.images.length < 10 && (
                  <label className="card" style={{ width: 96, height: 96, display: 'grid', placeItems: 'center', cursor: 'pointer', borderStyle: 'dashed' }}>
                    {uploading ? <span className="spinner" /> : <ImagePlus className="subtle" aria-label="Add image" />}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(event) => uploadImage(event.target.files?.[0])} />
                  </label>
                )}
              </div>
              <div style={{ marginTop: 12 }}><Field label="Or paste an image URL"><Input placeholder="https://…" onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); const url = event.currentTarget.value.trim(); if (/^https?:\/\//.test(url)) { form.set('images', [...v.images, { url, alt: v.name }]); event.currentTarget.value = ''; } } }} /></Field></div>
            </Card>

            {attributes.length > 0 && (
              <Card title={`${ws.typeConfig.label} details`}>
                <div className="form-grid">
                  {attributes.map((attribute) => (
                    <Field key={attribute.key} label={attribute.label} error={form.errors[`attributes.${attribute.key}`]} hint={attribute.type === 'list' ? 'Press Enter after each item' : undefined}>
                      {attribute.type === 'list' ? (
                        <TagInput value={v.attributes[attribute.key] || []} onChange={(value) => form.set('attributes', { ...v.attributes, [attribute.key]: value })} />
                      ) : (
                        <Input type={attribute.type === 'number' ? 'number' : 'text'} value={v.attributes[attribute.key] ?? ''} onChange={(event) => form.set('attributes', { ...v.attributes, [attribute.key]: event.target.value })} />
                      )}
                    </Field>
                  ))}
                </div>
              </Card>
            )}

            <Card title="Variants" subtitle="Sizes or versions with their own price. Customers must pick one." actions={<Button size="sm" icon={Plus} onClick={() => form.set('variants', [...v.variants, { name: '', price: v.price || 0, sku: '', active: true }])}>Add variant</Button>}>
              {v.variants.length === 0 ? <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>No variants — the base price is used.</p> : (
                <div className="stack stack--sm">
                  {v.variants.map((variant, index) => (
                    <div key={variant._id || index} className="row row--nowrap" style={{ alignItems: 'flex-end' }}>
                      <Field label={index === 0 ? 'Name' : undefined}><Input value={variant.name} onChange={(event) => setVariant(index, { name: event.target.value })} placeholder="Large" aria-label="Variant name" /></Field>
                      <Field label={index === 0 ? 'Price' : undefined}><Input type="number" min="0" step="0.01" value={variant.price} onChange={(event) => setVariant(index, { price: event.target.value })} aria-label="Variant price" /></Field>
                      <Switch checked={variant.active !== false} onChange={(value) => setVariant(index, { active: value })} aria-label="Variant active" />
                      <Button variant="ghost" iconOnly icon={Trash2} onClick={() => form.set('variants', v.variants.filter((_, i) => i !== index))} aria-label="Remove variant" />
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Customization options" subtitle="Add-ons and choices, e.g. spice level or extras." actions={<Button size="sm" icon={Plus} onClick={() => form.set('optionGroups', [...v.optionGroups, { name: '', required: false, maxSelect: 1, options: [{ name: '', priceDelta: 0 }] }])}>Add group</Button>}>
              {v.optionGroups.length === 0 ? <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>No customization options.</p> : (
                <div className="stack">
                  {v.optionGroups.map((group, gi) => (
                    <div key={group._id || gi} className="card card--pad" style={{ background: 'var(--surface-2)' }}>
                      <div className="row" style={{ alignItems: 'flex-end' }}>
                        <Field label="Group name"><Input value={group.name} onChange={(event) => setGroup(gi, { name: event.target.value })} placeholder="Spice level" /></Field>
                        <Field label="Max choices"><Input type="number" min="1" max="20" value={group.maxSelect} onChange={(event) => setGroup(gi, { maxSelect: event.target.value })} style={{ width: 90 }} /></Field>
                        <Switch checked={group.required} onChange={(value) => setGroup(gi, { required: value })} label="Required" />
                        <Button variant="ghost" iconOnly icon={Trash2} onClick={() => form.set('optionGroups', v.optionGroups.filter((_, i) => i !== gi))} aria-label="Remove group" />
                      </div>
                      <div className="stack stack--sm" style={{ marginTop: 12 }}>
                        {group.options.map((option, oi) => (
                          <div key={option._id || oi} className="row row--nowrap">
                            <Input value={option.name} onChange={(event) => setGroup(gi, { options: group.options.map((o, i) => (i === oi ? { ...o, name: event.target.value } : o)) })} placeholder="Option" aria-label="Option name" />
                            <Input type="number" min="0" step="0.01" value={option.priceDelta} onChange={(event) => setGroup(gi, { options: group.options.map((o, i) => (i === oi ? { ...o, priceDelta: event.target.value } : o)) })} aria-label="Extra price" style={{ width: 120 }} />
                            <Button variant="ghost" iconOnly icon={X} disabled={group.options.length <= 1} onClick={() => setGroup(gi, { options: group.options.filter((_, i) => i !== oi) })} aria-label="Remove option" />
                          </div>
                        ))}
                        <div><Button size="sm" variant="ghost" icon={Plus} onClick={() => setGroup(gi, { options: [...group.options, { name: '', priceDelta: 0 }] })}>Add option</Button></div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {customFields.length > 0 && (
              <Card title="Custom fields" subtitle="Defined in Settings → Advanced.">
                <div className="form-grid">
                  {customFields.map((field) => (
                    <Field key={field.key} label={field.label} required={field.required} error={form.errors[`customFields.${field.key}`]}>
                      {field.type === 'boolean' ? (
                        <Switch checked={Boolean(v.customFields[field.key])} onChange={(value) => form.set('customFields', { ...v.customFields, [field.key]: value })} />
                      ) : field.type === 'select' ? (
                        <Select value={v.customFields[field.key] || ''} onChange={(event) => form.set('customFields', { ...v.customFields, [field.key]: event.target.value })} placeholder="Choose…" options={field.options.map((option) => ({ value: option, label: option }))} />
                      ) : (
                        <Input type={field.type === 'number' ? 'number' : 'text'} value={v.customFields[field.key] ?? ''} onChange={(event) => form.set('customFields', { ...v.customFields, [field.key]: event.target.value })} />
                      )}
                    </Field>
                  ))}
                </div>
              </Card>
            )}
          </div>

          <div className="stack">
            <Card title="Visibility">
              <div className="stack">
                <Field label="Status"><Select {...form.bind('status')} options={[{ value: 'draft', label: 'Draft — hidden from customers' }, { value: 'published', label: 'Published' }, { value: 'archived', label: 'Archived' }]} /></Field>
                <Switch checked={v.available} onChange={(value) => form.set('available', value)} label="Available to order" description="Turn off temporarily without unpublishing." />
                <Switch checked={v.featured} onChange={(value) => form.set('featured', value)} label="Featured" description="Highlighted in the storefront." />
              </div>
            </Card>
            <Card title="Availability schedule" subtitle="Optional. Leave empty to sell any time.">
              <div className="stack">
                <div className="chips" style={{ flexWrap: 'wrap' }}>
                  {DAYS.map((day, index) => (
                    <button key={day} type="button" className="chip" aria-pressed={v.availability.days.includes(index)} onClick={() => form.set('availability', { ...v.availability, days: v.availability.days.includes(index) ? v.availability.days.filter((d) => d !== index) : [...v.availability.days, index].sort() })}>{day}</button>
                  ))}
                </div>
                <div className="grid grid--2">
                  <Field label="From"><Input type="time" value={v.availability.startTime || ''} onChange={(event) => form.set('availability', { ...v.availability, startTime: event.target.value })} /></Field>
                  <Field label="Until"><Input type="time" value={v.availability.endTime || ''} onChange={(event) => form.set('availability', { ...v.availability, endTime: event.target.value })} /></Field>
                </div>
              </div>
            </Card>
            {ws.hasModule('inventory') && (
              <Card title="Inventory">
                <div className="stack">
                  <Switch checked={trackInventory} onChange={(value) => form.set('trackInventory', value)} label="Track stock" description="Reserve stock on order and prevent overselling." />
                  {trackInventory && isNew && (
                    <div className="grid grid--2">
                      <Field label="Starting stock" hint="At the default branch"><Input type="number" min="0" {...form.bind('initialStock')} /></Field>
                      <Field label="Low-stock alert at"><Input type="number" min="0" {...form.bind('lowStockThreshold')} /></Field>
                    </div>
                  )}
                  {!isNew && existing.data?.inventory?.length > 0 && (
                    <dl className="kv">{existing.data.inventory.map((level) => <Fragment key={level._id}><dt>{level.branchId?.name}</dt><dd>{level.onHand - level.reserved} available ({level.reserved} reserved)</dd></Fragment>)}</dl>
                  )}
                  {!isNew && trackInventory && ws.can('inventory.read') && <Button size="sm" to={`${ws.base}/inventory?q=${encodeURIComponent(v.name)}`}>Manage stock</Button>}
                </div>
              </Card>
            )}
          </div>
        </div>
      </fieldset>
    </form>
  );
}

export function CategoriesPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useQuery((signal) => api.list(`/businesses/${ws.businessId}/categories`, { limit: 100 }, { signal }), [ws.businessId]);
  const [editing, setEditing] = useState(null);
  const form = useForm({ name: '', parentId: '', description: '', sortOrder: 0, active: true });

  const open = (category) => {
    form.setValues(category ? { name: category.name, parentId: category.parentId || '', description: category.description, sortOrder: category.sortOrder, active: category.active } : { name: '', parentId: '', description: '', sortOrder: (data?.items?.length || 0), active: true });
    form.setErrors({});
    setEditing(category || 'new');
  };
  const save = async () => {
    const body = { ...form.values, parentId: form.values.parentId || null, sortOrder: Number(form.values.sortOrder) || 0 };
    try {
      if (editing === 'new') await api.post(`/businesses/${ws.businessId}/categories`, body);
      else await api.patch(`/businesses/${ws.businessId}/categories/${editing._id}`, body);
      setEditing(null);
      reload();
      toast.success('Category saved');
    } catch (err) {
      if (!form.applyServerErrors(err)) toast.fromError(err, 'Could not save');
    }
  };
  const remove = async (category) => {
    if (!(await confirm({ title: `Delete ${category.name}?`, description: 'Items in it become uncategorized.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.delete(`/businesses/${ws.businessId}/categories/${category._id}`);
      reload();
    } catch (err) {
      toast.fromError(err, 'Could not delete');
    }
  };
  const items = data?.items || [];
  const parents = items.filter((item) => !item.parentId);
  const nameOf = (id) => items.find((item) => item._id === id)?.name;

  return (
    <div>
      <PageHeader title="Categories" description="Organise your catalog into categories and subcategories." actions={<Button variant="primary" icon={Plus} onClick={() => open(null)}>New category</Button>} />
      <DataTable
        id="categories"
        columns={[
          { key: 'name', header: 'Name', mobile: 'title', render: (category) => <strong>{category.parentId ? `${nameOf(category.parentId)} › ` : ''}{category.name}</strong> },
          { key: 'active', header: 'Status', render: (category) => <Badge tone={category.active ? 'success' : undefined}>{category.active ? 'Visible' : 'Hidden'}</Badge> },
          { key: 'sortOrder', header: 'Order', align: 'right' },
          { key: 'actions', header: '', render: (category) => <span className="row row--nowrap"><Button size="sm" onClick={() => open(category)}>Edit</Button><Button size="sm" variant="ghost" iconOnly icon={Trash2} onClick={() => remove(category)} aria-label={`Delete ${category.name}`} /></span> }
        ]}
        rows={items}
        loading={loading}
        error={error}
        onRetry={reload}
        empty={<EmptyState icon={FolderTree} title="No categories yet" action={<Button variant="primary" onClick={() => open(null)}>Create category</Button>} />}
      />
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} title={editing === 'new' ? 'New category' : 'Edit category'} footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        <div className="stack">
          <Field label="Name" error={form.errors.name} required><Input {...form.bind('name')} autoFocus /></Field>
          <Field label="Parent category" hint="Leave empty for a top-level category." error={form.errors.parentId}>
            <Select {...form.bind('parentId')} placeholder="None (top level)">
              {parents.filter((parent) => parent._id !== editing?._id).map((parent) => <option key={parent._id} value={parent._id}>{parent.name}</option>)}
            </Select>
          </Field>
          <Field label="Description"><Textarea rows={2} {...form.bind('description')} /></Field>
          <Field label="Sort order"><Input type="number" min="0" {...form.bind('sortOrder', { type: 'number' })} /></Field>
          <Switch checked={form.values.active} onChange={(value) => form.set('active', value)} label="Visible in storefront" />
        </div>
      </Dialog>
    </div>
  );
}
