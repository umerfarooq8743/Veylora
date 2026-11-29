import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Building2, Clock, CreditCard, Globe, Palette, Plus, Settings2, ShoppingCart, Truck, Users, Bell, Boxes, ClipboardList, Trash2, Wrench, Shield, Download } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input, Segmented, Select, Switch, Textarea } from '../../components/ui/Field';
import { Alert, Avatar, Card, PageHeader, Skeleton } from '../../components/ui/Display';
import { PAYMENT_METHOD } from '../../constants/status';

const SECTIONS = [
  { key: 'business', label: 'Business profile', icon: Building2, permission: 'business.update' },
  { key: 'general', label: 'General & hours', icon: Clock },
  { key: 'appearance', label: 'Appearance', icon: Palette },
  { key: 'modules', label: 'Modules', icon: Wrench, permission: 'business.update' },
  { key: 'orders', label: 'Orders', icon: ClipboardList },
  { key: 'inventory', label: 'Inventory', icon: Boxes },
  { key: 'checkout', label: 'Checkout', icon: ShoppingCart },
  { key: 'delivery', label: 'Delivery', icon: Truck },
  { key: 'financial', label: 'Financial', icon: CreditCard },
  { key: 'notifications', label: 'Notifications', icon: Bell },
  { key: 'customers', label: 'Customers & loyalty', icon: Users },
  { key: 'localization', label: 'Localization', icon: Globe },
  { key: 'advanced', label: 'Advanced', icon: Settings2 },
  { key: 'security', label: 'Security & data', icon: Shield }
];

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MODULE_LABELS = { catalog: 'Catalog', inventory: 'Inventory', orders: 'Orders', customers: 'Customers (CRM)', delivery: 'Delivery', payments: 'Payments', promotions: 'Promotions & coupons', reviews: 'Reviews', analytics: 'Analytics dashboard', team: 'Team', audit: 'Audit log' };
const CORE_MODULES = ['catalog', 'orders', 'team'];

/** Field descriptors for simple registry sections. */
const SIMPLE_FIELDS = {
  orders: [
    { key: 'autoConfirm', type: 'switch', label: 'Confirm orders automatically', description: 'New orders skip the pending step and reserve stock immediately.' },
    { key: 'requireCustomerPhone', type: 'switch', label: 'Require a phone number at checkout' },
    { key: 'numberPrefix', type: 'text', label: 'Order number prefix', hint: 'e.g. ORD → ORD-00042' },
    { key: 'minimumOrderAmount', type: 'number', label: 'Minimum order amount' },
    { key: 'customerCancellableStatuses', type: 'statuses', label: 'Customers can cancel while the order is…' }
  ],
  inventory: [
    { key: 'allowNegativeStock', type: 'switch', label: 'Allow selling when out of stock (backorders)' },
    { key: 'restockOnCancel', type: 'switch', label: 'Return stock when a confirmed order is cancelled' },
    { key: 'hideOutOfStock', type: 'switch', label: 'Hide out-of-stock items in the storefront', description: 'Sold-out items are always blocked at checkout.' },
    { key: 'defaultLowStockThreshold', type: 'number', label: 'Default low-stock alert threshold' }
  ],
  checkout: [
    { key: 'allowDelivery', type: 'switch', label: 'Offer delivery' },
    { key: 'allowPickup', type: 'switch', label: 'Offer pickup' },
    { key: 'allowOrderNotes', type: 'switch', label: 'Let customers add notes to orders' }
  ],
  delivery: [
    { key: 'defaultFee', type: 'number', label: 'Default delivery fee', hint: 'Used when a branch has no delivery zones.' },
    { key: 'freeDeliveryThreshold', type: 'number', label: 'Free delivery from', hint: '0 disables free delivery.' },
    { key: 'defaultEstimateMinutes', type: 'number', label: 'Default delivery estimate (minutes)' }
  ],
  notifications: [
    { key: 'notifyStaffOnNewOrder', type: 'switch', label: 'Notify staff about new orders' },
    { key: 'emailStaffOnNewOrder', type: 'switch', label: 'Also email staff about new orders', description: 'Needs an email provider configured on the platform.' },
    { key: 'notifyLowStock', type: 'switch', label: 'Low-stock alerts for inventory managers' },
    { key: 'notifyCustomerOnStatusChange', type: 'switch', label: 'Notify customers when their order status changes' }
  ],
  customers: [
    { key: 'loyaltyEnabled', type: 'switch', label: 'Award loyalty points on completed orders' },
    { key: 'pointsPerCurrencyUnit', type: 'number', label: 'Points per currency unit', hint: '0.01 = 1 point per 100 spent', step: '0.001' },
    { key: 'repeatCustomerThreshold', type: 'number', label: 'Orders before a customer counts as repeat' }
  ],
  localization: [
    { key: 'direction', type: 'select', label: 'Text direction', options: [{ value: 'auto', label: 'Automatic from locale' }, { value: 'ltr', label: 'Left to right' }, { value: 'rtl', label: 'Right to left' }] },
    { key: 'weekStartsOn', type: 'select', label: 'Week starts on', options: DAY_NAMES.map((label, value) => ({ value, label })) }
  ]
};

function SectionForm({ section, initial, onSaved, readOnly, children }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);
  useEffect(() => setValues(initial), [initial]);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);

  const save = async (event) => {
    event.preventDefault();
    setPending(true);
    setErrors({});
    try {
      const settings = await api.patch(`/businesses/${ws.businessId}/settings/${section}`, values);
      onSaved(settings);
      toast.success('Settings saved');
    } catch (err) {
      setErrors(err.fieldErrors || {});
      toast.fromError(err, 'Could not save settings');
    } finally {
      setPending(false);
    }
  };
  const set = (key, value) => setValues((current) => ({ ...current, [key]: value }));
  return (
    <form onSubmit={save}>
      <fieldset disabled={readOnly} className="stack" style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        {children({ values, set, setValues, errors })}
        {errors[''] && <Alert tone="danger">{errors['']}</Alert>}
        {!readOnly && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {dirty && <Button onClick={() => setValues(initial)}>Discard</Button>}
            <Button type="submit" variant="primary" loading={pending} disabled={!dirty}>Save changes</Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

function SimpleFields({ fields, values, set, errors }) {
  const ws = useWorkspace();
  return fields.map((field) => {
    if (field.type === 'switch') return <Switch key={field.key} checked={values[field.key]} onChange={(value) => set(field.key, value)} label={field.label} description={field.description} />;
    if (field.type === 'statuses') {
      const options = (ws.workflow?.statuses || []).filter((status) => !status.terminal);
      return (
        <Field key={field.key} label={field.label} error={errors[field.key]}>
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            {options.map((status) => (
              <button key={status.key} type="button" className="chip" aria-pressed={values[field.key].includes(status.key)} onClick={() => set(field.key, values[field.key].includes(status.key) ? values[field.key].filter((s) => s !== status.key) : [...values[field.key], status.key])}>{status.label}</button>
            ))}
          </div>
        </Field>
      );
    }
    if (field.type === 'select') return <Field key={field.key} label={field.label} error={errors[field.key]}><Select value={values[field.key]} onChange={(event) => set(field.key, typeof field.options[0].value === 'number' ? Number(event.target.value) : event.target.value)} options={field.options} /></Field>;
    return (
      <Field key={field.key} label={field.label} hint={field.hint} error={errors[field.key]}>
        <Input type={field.type === 'number' ? 'number' : 'text'} step={field.step} min={field.type === 'number' ? 0 : undefined} value={values[field.key]} onChange={(event) => set(field.key, field.type === 'number' ? (event.target.value === '' ? '' : Number(event.target.value)) : event.target.value)} />
      </Field>
    );
  });
}

function BusinessProfile() {
  const ws = useWorkspace();
  const toast = useToast();
  const { refresh } = useAuth();
  const b = ws.business;
  const initial = useMemo(() => ({ name: b.name, description: b.description, logoUrl: b.logoUrl, coverUrl: b.coverUrl, contact: { ...b.contact }, address: { ...b.address }, currency: b.currency, timezone: b.timezone, locale: b.locale, tax: { ...b.tax } }), [b]);
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(false);
  const set = (path, value) => setValues((current) => {
    const [a, c] = path.split('.');
    return c ? { ...current, [a]: { ...current[a], [c]: value } } : { ...current, [a]: value };
  });
  const upload = async (file, purpose) => {
    if (!file) return;
    try {
      const result = await api.upload(`/businesses/${ws.businessId}/uploads`, file, { purpose });
      set(purpose === 'logo' ? 'logoUrl' : 'coverUrl', result.url);
    } catch (err) {
      toast.fromError(err, 'Upload failed');
    }
  };
  const save = async (event) => {
    event.preventDefault();
    setPending(true);
    try {
      await api.patch(`/businesses/${ws.businessId}`, { ...values, tax: { ...values.tax, rate: Number(values.tax.rate) || 0 } });
      await ws.reload();
      refresh();
      toast.success('Business profile saved');
    } catch (err) {
      setErrors(err.fieldErrors || {});
      toast.fromError(err, 'Could not save');
    } finally {
      setPending(false);
    }
  };
  return (
    <form className="stack" onSubmit={save}>
      <Card title="Identity">
        <div className="stack">
          <div className="row">
            <Avatar name={values.name} src={values.logoUrl} size="lg" square />
            <label className="btn btn--secondary btn--sm">Upload logo<input type="file" accept="image/*" hidden onChange={(event) => upload(event.target.files?.[0], 'logo')} /></label>
            <label className="btn btn--secondary btn--sm">Upload cover<input type="file" accept="image/*" hidden onChange={(event) => upload(event.target.files?.[0], 'cover')} /></label>
          </div>
          <div className="form-grid">
            <Field label="Business name" error={errors.name} required><Input value={values.name} onChange={(event) => set('name', event.target.value)} /></Field>
            <Field label="Business type"><Input value={ws.typeConfig.label} disabled /></Field>
            <Field label="Description" className="span-2" error={errors.description}><Textarea rows={3} value={values.description} onChange={(event) => set('description', event.target.value)} /></Field>
          </div>
        </div>
      </Card>
      <Card title="Contact & address">
        <div className="form-grid">
          <Field label="Email" error={errors['contact.email']}><Input type="email" value={values.contact.email} onChange={(event) => set('contact.email', event.target.value)} /></Field>
          <Field label="Phone" error={errors['contact.phone']}><Input type="tel" value={values.contact.phone} onChange={(event) => set('contact.phone', event.target.value)} /></Field>
          <Field label="Website" error={errors['contact.website']} className="span-2"><Input type="url" value={values.contact.website} onChange={(event) => set('contact.website', event.target.value)} placeholder="https://" /></Field>
          <Field label="Street address" className="span-2"><Input value={values.address.line1} onChange={(event) => set('address.line1', event.target.value)} /></Field>
          <Field label="City"><Input value={values.address.city} onChange={(event) => set('address.city', event.target.value)} /></Field>
          <Field label="Country"><Input value={values.address.country} onChange={(event) => set('address.country', event.target.value)} /></Field>
        </div>
      </Card>
      <Card title="Regional & tax">
        <div className="form-grid">
          <Field label="Currency" hint="ISO code, e.g. PKR, USD" error={errors.currency}><Input value={values.currency} maxLength={3} onChange={(event) => set('currency', event.target.value.toUpperCase())} /></Field>
          <Field label="Timezone" error={errors.timezone}><Input value={values.timezone} onChange={(event) => set('timezone', event.target.value)} /></Field>
          <Field label="Locale" hint="e.g. en-PK, ur-PK, ar-AE" error={errors.locale}><Input value={values.locale} onChange={(event) => set('locale', event.target.value)} /></Field>
          <div />
          <div className="span-2"><Switch checked={values.tax.enabled} onChange={(value) => set('tax.enabled', value)} label="Charge tax" /></div>
          {values.tax.enabled && (
            <>
              <Field label="Tax label"><Input value={values.tax.label} onChange={(event) => set('tax.label', event.target.value)} /></Field>
              <Field label="Rate (%)" error={errors['tax.rate']}><Input type="number" min="0" max="100" step="0.01" value={values.tax.rate} onChange={(event) => set('tax.rate', event.target.value)} /></Field>
              <Field label="Registration number"><Input value={values.tax.registrationNumber} onChange={(event) => set('tax.registrationNumber', event.target.value)} /></Field>
              <Switch checked={values.tax.inclusive} onChange={(value) => set('tax.inclusive', value)} label="Prices include tax" />
            </>
          )}
        </div>
      </Card>
      <div className="row" style={{ justifyContent: 'flex-end' }}><Button type="submit" variant="primary" loading={pending}>Save profile</Button></div>
    </form>
  );
}

function ModulesSection() {
  const ws = useWorkspace();
  const toast = useToast();
  const [modules, setModules] = useState(ws.business.modules?.length ? ws.business.modules : []);
  const metadata = useQuery((signal) => api.get('/businesses/metadata', null, { signal }), []);
  const available = metadata.data?.businessTypes?.find((type) => type.key === ws.business.type)?.modules || [];
  const all = Object.keys(MODULE_LABELS);
  const effective = modules.length ? modules : available;
  const canEdit = ws.role === 'owner' || ws.role === 'platform_admin';
  const save = async () => {
    try {
      await api.patch(`/businesses/${ws.businessId}`, { modules: [...new Set([...effective, ...CORE_MODULES])] });
      await ws.reload();
      toast.success('Modules updated');
    } catch (err) {
      toast.fromError(err, 'Could not update modules');
    }
  };
  return (
    <Card title="Enabled modules" subtitle="Turn features on or off for this business. Disabled modules are hidden and their APIs refuse requests.">
      <div className="stack">
        {!canEdit && <Alert tone="info">Only the business owner can change modules.</Alert>}
        <div className="grid grid--2">
          {all.map((key) => (
            <Switch key={key} checked={effective.includes(key) || CORE_MODULES.includes(key)} disabled={!canEdit || CORE_MODULES.includes(key)} onChange={(value) => setModules(value ? [...effective, key] : effective.filter((item) => item !== key))} label={MODULE_LABELS[key]} description={CORE_MODULES.includes(key) ? 'Always on' : undefined} />
          ))}
        </div>
        {canEdit && <div className="row" style={{ justifyContent: 'flex-end' }}><Button variant="primary" onClick={save}>Save modules</Button></div>}
      </div>
    </Card>
  );
}

export function SettingsPage() {
  const { section = 'business' } = useParams();
  const navigate = useNavigate();
  const ws = useWorkspace();
  const settingsQuery = useQuery((signal) => api.get(`/businesses/${ws.businessId}/settings`, null, { signal }), [ws.businessId]);
  const integrations = useQuery((signal) => api.get(`/businesses/${ws.businessId}/payments/summary`, null, { signal }), [ws.businessId], { enabled: ws.can('payments.read') && ws.hasModule('payments') });
  const visible = SECTIONS.filter((item) => !item.permission || ws.can(item.permission));
  const current = visible.find((item) => item.key === section) ? section : visible[0]?.key;
  const readOnly = !ws.can('settings.update');
  const onSaved = (settings) => {
    settingsQuery.setData(settings);
    ws.reload();
  };
  const settings = settingsQuery.data;

  const renderSection = () => {
    if (current === 'business') return <BusinessProfile />;
    if (current === 'modules') return <ModulesSection />;
    if (current === 'security') {
      return (
        <div className="stack">
          <Card title="Account security">
            <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>Passwords, active sessions and login history are managed per person in their account. Passwords need 8+ characters with letters and numbers; accounts lock for 15 minutes after 5 failed sign-ins; sessions expire after 30 days of inactivity.</p>
            <div style={{ marginTop: 12 }}><Button to="/account?tab=security">Open my security settings</Button></div>
          </Card>
          <Card title="Permission policies">
            <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>Access is controlled by roles. Members can only grant permissions they hold, and only owners can grant the admin role.</p>
            <div style={{ marginTop: 12 }} className="row"><Button to={`${ws.base}/roles`}>Manage roles</Button><Button to={`${ws.base}/team`}>Manage team</Button></div>
          </Card>
          <Card title="Data export">
            <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>Export orders, products, customers and reports as CSV (opens in Excel).</p>
            <div style={{ marginTop: 12 }} className="row"><Button icon={Download} to={`${ws.base}/reports`}>Reports & exports</Button></div>
          </Card>
        </div>
      );
    }
    if (!settings) return <Skeleton height={300} />;

    if (SIMPLE_FIELDS[current]) {
      return (
        <Card title={SECTIONS.find((item) => item.key === current).label}>
          <SectionForm section={current} initial={settings[current]} onSaved={onSaved} readOnly={readOnly}>
            {(form) => <SimpleFields fields={SIMPLE_FIELDS[current]} {...form} />}
          </SectionForm>
        </Card>
      );
    }
    if (current === 'general') {
      return (
        <Card title="General & business hours">
          <SectionForm section="general" initial={settings.general} onSaved={onSaved} readOnly={readOnly}>
            {({ values, set }) => (
              <>
                <Switch checked={values.acceptingOrders} onChange={(value) => set('acceptingOrders', value)} label="Accepting orders" description="Turn off to pause new orders without hiding your storefront." />
                <Switch checked={Boolean(values.enforceHours)} onChange={(value) => set('enforceHours', value)} label="Only accept orders during opening hours" description="Customers see Open/Closed on your storefront either way; with this on, checkout is blocked while you're closed." />
                <Field label="Date format"><Select value={values.dateFormat} onChange={(event) => set('dateFormat', event.target.value)} options={['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].map((value) => ({ value, label: value }))} /></Field>
                <div className="stack stack--sm">
                  <strong style={{ fontSize: 'var(--text-sm)' }}>Opening hours</strong>
                  {values.businessHours.map((entry, index) => (
                    <div key={entry.day} className="row row--nowrap">
                      <span style={{ width: 96, fontSize: 'var(--text-sm)' }}>{DAY_NAMES[entry.day]}</span>
                      <Switch checked={!entry.closed} onChange={(open) => set('businessHours', values.businessHours.map((item, i) => (i === index ? { ...item, closed: !open } : item)))} aria-label={`${DAY_NAMES[entry.day]} open`} />
                      <Input type="time" value={entry.open} disabled={entry.closed} onChange={(event) => set('businessHours', values.businessHours.map((item, i) => (i === index ? { ...item, open: event.target.value } : item)))} aria-label={`${DAY_NAMES[entry.day]} opens`} />
                      <Input type="time" value={entry.close} disabled={entry.closed} onChange={(event) => set('businessHours', values.businessHours.map((item, i) => (i === index ? { ...item, close: event.target.value } : item)))} aria-label={`${DAY_NAMES[entry.day]} closes`} />
                    </div>
                  ))}
                </div>
              </>
            )}
          </SectionForm>
        </Card>
      );
    }
    if (current === 'appearance') {
      return (
        <Card title="Appearance" subtitle="Brand colours and shape apply to your storefront and this workspace. Each person picks light/dark mode in their account.">
          <SectionForm section="appearance" initial={settings.appearance} onSaved={onSaved} readOnly={readOnly}>
            {({ values, set, errors }) => (
              <>
                <div className="form-grid">
                  <Field label="Primary colour" error={errors.primaryColor}><div className="color-input"><input type="color" value={values.primaryColor} onChange={(event) => set('primaryColor', event.target.value)} aria-label="Primary colour picker" /><Input value={values.primaryColor} onChange={(event) => set('primaryColor', event.target.value)} /></div></Field>
                  <Field label="Accent colour" error={errors.accentColor}><div className="color-input"><input type="color" value={values.accentColor} onChange={(event) => set('accentColor', event.target.value)} aria-label="Accent colour picker" /><Input value={values.accentColor} onChange={(event) => set('accentColor', event.target.value)} /></div></Field>
                </div>
                <Field label="Corner style"><Segmented label="Corner style" value={values.radius} onChange={(value) => set('radius', value)} options={[{ value: 'sharp', label: 'Sharp' }, { value: 'soft', label: 'Soft' }, { value: 'round', label: 'Round' }]} /></Field>
                <Field label="Density"><Segmented label="Density" value={values.density} onChange={(value) => set('density', value)} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} /></Field>
                <div className="card card--pad" style={{ '--brand': values.primaryColor, '--accent': values.accentColor }} data-radius={values.radius}>
                  <div className="row"><Button variant="primary">Primary button</Button><Button variant="soft">Soft button</Button><span className="badge badge--accent">Badge</span></div>
                </div>
              </>
            )}
          </SectionForm>
        </Card>
      );
    }
    if (current === 'financial') {
      const stripe = integrations.data?.providers?.find((provider) => provider.key === 'stripe');
      return (
        <Card title="Financial">
          <SectionForm section="financial" initial={settings.financial} onSaved={onSaved} readOnly={readOnly}>
            {({ values, set, errors }) => (
              <>
                <Field label="Payment methods" error={errors.paymentMethods}>
                  <div className="stack stack--sm">
                    {Object.entries(PAYMENT_METHOD).map(([key, label]) => (
                      <Checkbox key={key} checked={values.paymentMethods.includes(key)} onChange={(checked) => set('paymentMethods', checked ? [...values.paymentMethods, key] : values.paymentMethods.filter((item) => item !== key))} label={key === 'card' ? `${label}${stripe && !stripe.configured ? ' — not available until a card provider is configured' : ''}` : label} />
                    ))}
                  </div>
                </Field>
                <Field label="Invoice number prefix" error={errors.invoicePrefix}><Input value={values.invoicePrefix} onChange={(event) => set('invoicePrefix', event.target.value.toUpperCase())} /></Field>
                <Field label="Invoice footer" hint="Printed at the bottom of invoices." error={errors.invoiceFooter}><Textarea rows={3} value={values.invoiceFooter} onChange={(event) => set('invoiceFooter', event.target.value)} /></Field>
                <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>Tax rates and currency are set in Business profile. Discounts are managed in Coupons.</p>
              </>
            )}
          </SectionForm>
        </Card>
      );
    }
    if (current === 'advanced') {
      return (
        <Card title="Advanced" subtitle="Custom labels, product fields and feature flags.">
          <SectionForm section="advanced" initial={settings.advanced} onSaved={onSaved} readOnly={readOnly}>
            {({ values, set, errors }) => (
              <>
                <div className="form-grid">
                  <Field label="Label for one item" error={errors['labels.product']}><Input value={values.labels.product} onChange={(event) => set('labels', { ...values.labels, product: event.target.value })} /></Field>
                  <Field label="Label for many items" error={errors['labels.products']}><Input value={values.labels.products} onChange={(event) => set('labels', { ...values.labels, products: event.target.value })} /></Field>
                  <Field label="Label for categories" error={errors['labels.category']}><Input value={values.labels.category} onChange={(event) => set('labels', { ...values.labels, category: event.target.value })} /></Field>
                </div>
                <div className="row row--between"><strong style={{ fontSize: 'var(--text-sm)' }}>Custom product fields</strong><Button size="sm" icon={Plus} onClick={() => set('customFields', [...values.customFields, { key: '', label: '', type: 'text', required: false, options: [] }])}>Add field</Button></div>
                {errors.customFields && <Alert tone="danger">{errors.customFields}</Alert>}
                {values.customFields.map((field, index) => {
                  const update = (patch) => set('customFields', values.customFields.map((item, i) => (i === index ? { ...item, ...patch } : item)));
                  return (
                    <div key={index} className="card card--pad" style={{ background: 'var(--surface-2)' }}>
                      <div className="form-grid">
                        <Field label="Label" error={errors[`customFields.${index}.label`]}><Input value={field.label} onChange={(event) => update({ label: event.target.value, key: field.key || event.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) })} /></Field>
                        <Field label="Key" hint="Lowercase, used in exports" error={errors[`customFields.${index}.key`]}><Input value={field.key} onChange={(event) => update({ key: event.target.value })} /></Field>
                        <Field label="Type"><Select value={field.type} onChange={(event) => update({ type: event.target.value })} options={[{ value: 'text', label: 'Text' }, { value: 'number', label: 'Number' }, { value: 'boolean', label: 'Yes / no' }, { value: 'select', label: 'Choice list' }]} /></Field>
                        {field.type === 'select' && <Field label="Choices (comma separated)"><Input value={field.options.join(', ')} onChange={(event) => update({ options: event.target.value.split(',').map((option) => option.trim()).filter(Boolean) })} /></Field>}
                        <div className="row"><Switch checked={field.required} onChange={(value) => update({ required: value })} label="Required" /><Button variant="ghost" icon={Trash2} onClick={() => set('customFields', values.customFields.filter((_, i) => i !== index))}>Remove</Button></div>
                      </div>
                    </div>
                  );
                })}
                <div className="row row--between"><strong style={{ fontSize: 'var(--text-sm)' }}>Feature flags</strong><Button size="sm" icon={Plus} onClick={() => { const name = window.prompt('Flag name (letters, numbers, underscores)'); if (name && /^[a-z][a-zA-Z0-9_]{0,40}$/.test(name)) set('featureFlags', { ...values.featureFlags, [name]: true }); }}>Add flag</Button></div>
                {Object.keys(values.featureFlags).length === 0 && <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>No feature flags. Flags are available to integrations and future modules via the business context API.</p>}
                {Object.entries(values.featureFlags).map(([name, enabled]) => (
                  <div key={name} className="row row--between"><Switch checked={enabled} onChange={(value) => set('featureFlags', { ...values.featureFlags, [name]: value })} label={<span className="mono">{name}</span>} /><Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label={`Remove ${name}`} onClick={() => { const next = { ...values.featureFlags }; delete next[name]; set('featureFlags', next); }} /></div>
                ))}
              </>
            )}
          </SectionForm>
        </Card>
      );
    }
    return null;
  };

  return (
    <div>
      <PageHeader title="Settings" description={readOnly ? 'You can view settings. Ask an owner or admin to change them.' : 'Configure how this business works. Every setting is validated and applied by the server.'} />
      <div className="mobile-only" style={{ marginBottom: 16, width: '100%' }}>
        <Select value={current} onChange={(event) => navigate(`${ws.base}/settings/${event.target.value}`)} aria-label="Settings section" options={visible.map((item) => ({ value: item.key, label: item.label }))} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 220px) minmax(0, 1fr)', gap: 'var(--space-6)' }} className="settings-layout">
        <nav className="desktop-only" aria-label="Settings sections" style={{ display: 'flex', flexDirection: 'column', gap: 2, position: 'sticky', top: 80, alignSelf: 'start' }}>
          {visible.map((item) => (
            <button key={item.key} type="button" className={`sidebar__link ${current === item.key ? 'active' : ''}`} style={{ border: 0, textAlign: 'left' }} onClick={() => navigate(`${ws.base}/settings/${item.key}`)} aria-current={current === item.key ? 'page' : undefined}>
              <item.icon aria-hidden="true" />{item.label}
            </button>
          ))}
        </nav>
        <div style={{ minWidth: 0 }}>{renderSection()}</div>
      </div>
      <style>{'@media (max-width: 1024px) { .settings-layout { grid-template-columns: minmax(0, 1fr) !important; } }'}</style>
    </div>
  );
}
