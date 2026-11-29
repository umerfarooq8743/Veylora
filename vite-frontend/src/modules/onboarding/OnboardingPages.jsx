import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, ChefHat, Package, Plus, ShoppingBasket, Store, UtensilsCrossed, Wrench } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea, useForm } from '../../components/ui/Field';
import { Alert, Avatar, Badge, Card, EmptyState, PageHeader } from '../../components/ui/Display';
import { BUSINESS_STATUS } from '../../constants/status';

const TYPE_ICONS = { home_chef: ChefHat, restaurant: UtensilsCrossed, cloud_kitchen: UtensilsCrossed, grocery: ShoppingBasket, retail: Store, marketplace: Package, services: Wrench, other: Building2 };
const CURRENCIES = ['PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'INR'];

/** Self-serve business onboarding: the creator becomes the owner. */
export function CreateBusinessPage() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: metadata } = useQuery((signal) => api.get('/businesses/metadata', null, { signal }), []);
  const form = useForm({ name: '', type: 'home_chef', description: '', currency: 'PKR', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Karachi', locale: 'en-PK', phone: '', city: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const { phone, city, ...rest } = form.values;
      const business = await api.post('/businesses', { ...rest, contact: { phone }, address: { city } });
      await refresh();
      toast.success(`${business.name} is ready`, business.status === 'pending' ? 'It will be visible to customers after approval.' : undefined);
      navigate(`/app/${business._id}`, { replace: true });
    } catch (err) {
      if (!form.applyServerErrors(err)) setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="stack" style={{ maxWidth: 820, margin: '0 auto' }}>
      <PageHeader title="Create your business" description="Set up a workspace for your kitchen, shop or service. You can change everything later in Settings." />
      {error && <Alert tone="danger">{error.message}</Alert>}
      <form className="stack" onSubmit={submit}>
        <Card title="What kind of business is it?" subtitle="This sets sensible defaults for your catalog, order workflow and enabled modules.">
          <div className="grid grid--auto" role="radiogroup" aria-label="Business type" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(170px, 100%), 1fr))' }}>
            {(metadata?.businessTypes || [{ key: 'home_chef', label: 'Home chef' }]).map((type) => {
              const Icon = TYPE_ICONS[type.key] || Building2;
              const selected = form.values.type === type.key;
              return (
                <button key={type.key} type="button" role="radio" aria-checked={selected} className="card card--interactive" onClick={() => form.set('type', type.key)}
                  style={{ padding: 'var(--space-4)', textAlign: 'left', borderColor: selected ? 'var(--brand)' : undefined, boxShadow: selected ? 'var(--ring)' : undefined }}>
                  <Icon size={20} style={{ color: 'var(--brand)' }} />
                  <strong style={{ display: 'block', marginTop: 8, fontSize: 'var(--text-sm)' }}>{type.label}</strong>
                </button>
              );
            })}
          </div>
        </Card>
        <Card title="Business details">
          <div className="form-grid">
            <Field label="Business name" error={form.errors.name} required className="span-2"><Input {...form.bind('name')} autoFocus /></Field>
            <Field label="Description" error={form.errors.description} className="span-2"><Textarea rows={3} {...form.bind('description')} /></Field>
            <Field label="Phone"><Input type="tel" {...form.bind('phone')} /></Field>
            <Field label="City"><Input {...form.bind('city')} /></Field>
            <Field label="Currency" error={form.errors.currency}><Select {...form.bind('currency')} options={CURRENCIES.map((value) => ({ value, label: value }))} /></Field>
            <Field label="Timezone" error={form.errors.timezone}><Input {...form.bind('timezone')} /></Field>
          </div>
        </Card>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button type="submit" variant="primary" size="lg" iconRight={ArrowRight} loading={pending}>Create business</Button>
        </div>
      </form>
    </div>
  );
}

/** /app — opens the last used business, or lists memberships. */
export function WorkspacePicker() {
  const { memberships, user } = useAuth();
  if (memberships.length === 1) return <Navigate to={`/app/${memberships[0].business._id}`} replace />;
  const last = memberships.find((membership) => membership.business._id === user.lastBusinessId);
  if (last) return <Navigate to={`/app/${last.business._id}`} replace />;
  return (
    <div className="stack" style={{ maxWidth: 760, margin: '0 auto' }}>
      <PageHeader title="Your businesses" actions={<Button variant="primary" icon={Plus} to="/start">Create business</Button>} />
      {memberships.length === 0 ? (
        <EmptyState icon={Building2} title="You're not part of a business yet" description="Create your own business, or ask an owner to invite you to theirs." action={<Button variant="primary" to="/start">Create a business</Button>} />
      ) : (
        <div className="grid grid--2">
          {memberships.map((membership) => (
            <Button key={membership.business._id} to={`/app/${membership.business._id}`} className="card card--interactive business-card" style={{ height: 'auto', justifyContent: 'flex-start' }}>
              <Avatar name={membership.business.name} src={membership.business.logoUrl} size="lg" square />
              <span style={{ textAlign: 'left', minWidth: 0 }}>
                <strong className="truncate" style={{ display: 'block' }}>{membership.business.name}</strong>
                <span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{membership.role.replace(/_/g, ' ')}</span>{' '}
                {membership.business.status !== 'active' && <Badge tone={BUSINESS_STATUS[membership.business.status]?.tone}>{BUSINESS_STATUS[membership.business.status]?.label}</Badge>}
              </span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
