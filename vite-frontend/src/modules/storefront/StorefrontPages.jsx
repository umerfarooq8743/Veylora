import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Banknote, Clock, Flag, Heart, HeartHandshake, MapPin, Phone, Search, ShieldCheck, Star, Store, TicketPercent } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useFavorites } from '../../app/providers/FavoritesProvider';
import { useBusinessTheme } from '../../app/providers/ThemeProvider';
import { moneyFor, ProductImage } from '../../components/commerce/Commerce';
import { ProductBrowser } from '../../components/commerce/ProductBrowser';
import { ProductCard, ProductGridSkeleton } from '../../components/commerce/ProductCard';
import { ProductDialog } from '../../components/commerce/ProductDialog';
import { Button } from '../../components/ui/Button';
import { FormDialog } from '../../components/ui/Dialog';
import { Alert, Avatar, Badge, EmptyState, ErrorState, PageHeader, Pagination, Skeleton } from '../../components/ui/Display';
import { Field, Input, Textarea } from '../../components/ui/Field';
import { useListParams, usePageTitle, useQuery, useSearchField } from '../../hooks';
import { startingPrice } from '../../utils/cart';
import { assetUrl, colorFor } from '../../utils/format';
import { loginPath } from '../../utils/navigation';

const BUSINESS_TYPES = [
  { value: '', label: 'All' },
  { value: 'home_chef', label: 'Home chefs' },
  { value: 'restaurant', label: 'Restaurants' },
  { value: 'cloud_kitchen', label: 'Cloud kitchens' },
  { value: 'grocery', label: 'Grocery' },
  { value: 'retail', label: 'Retail' },
  { value: 'services', label: 'Services' }
];

/** Business tile with a colour cover generated from the name (or the real cover image). */
export function BusinessCard({ business }) {
  return (
    <Link to={`/store/${business.slug}`} className="biz-card">
      <div className="biz-card__cover" style={{ '--avatar-bg': business.coverUrl ? `center / cover url(${assetUrl(business.coverUrl)})` : colorFor(business.name) }} />
      <div className="biz-card__body">
        <Avatar name={business.name} src={business.logoUrl} size="lg" square />
        <div className="biz-card__text">
          <strong className="truncate">{business.name}</strong>
          <span>{[business.typeLabel, business.address?.city].filter(Boolean).join(' · ')}</span>
        </div>
        <ArrowRight aria-hidden="true" />
      </div>
    </Link>
  );
}

function SectionHead({ title, description, action }) {
  return (
    <div className="section-head">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}

function HeroShowcase({ products }) {
  return (
    <div className="hero__art" aria-hidden="true">
      {products.map((product) => (
        <figure key={product._id} className="hero__card">
          <ProductImage src={product.images[0].url} name={product.name} />
          <figcaption>
            <strong className="truncate">{product.name}</strong>
            <span>{moneyFor(product.businessId)(startingPrice(product))}</span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

export function DiscoverPage() {
  const { isAuthenticated } = useAuth();
  const { data: businesses } = useQuery((signal) => api.list('/storefront/businesses', { limit: 8 }, { signal }), []);
  const { data: highlights } = useQuery((signal) => api.list('/storefront/products', { limit: 6, sort: '-rating.average' }, { signal }), []);
  const showcase = (highlights?.items || []).filter((product) => product.images?.[0]?.url).slice(0, 3);
  usePageTitle('Discover local businesses');
  return (
    <div className="stack stack--xl">
      <section className="hero" data-art={showcase.length === 3 || undefined}>
        <div className="hero__copy">
          <h1 className="hero__title">Everything local, in one place.</h1>
          <p className="hero__text">Order home-cooked meals, groceries and more from independent businesses near you — or run your own on Veylora.</p>
          <div className="row">
            <Button variant="primary" size="lg" to="/businesses" iconRight={ArrowRight}>Browse businesses</Button>
            <Button size="lg" to={isAuthenticated ? '/start' : '/register?intent=sell'}>Start selling</Button>
          </div>
          <ul className="hero__trust list-plain">
            <li><ShieldCheck aria-hidden="true" />Prices verified at checkout</li>
            <li><Banknote aria-hidden="true" />Pay cash on delivery</li>
            <li><HeartHandshake aria-hidden="true" />Independent local sellers</li>
          </ul>
        </div>
        {showcase.length === 3 && <HeroShowcase products={showcase} />}
      </section>

      {businesses?.items?.length > 0 && (
        <section className="stack">
          <SectionHead title="Businesses" description="Independent sellers on Veylora" action={<Button variant="ghost" to="/businesses" iconRight={ArrowRight}>See all</Button>} />
          <div className="rail">
            {businesses.items.map((business) => <BusinessCard key={business._id} business={business} />)}
          </div>
        </section>
      )}

      <section className="stack">
        <SectionHead title="Discover" description="Dishes and products from every business" />
        <ProductBrowser />
      </section>
    </div>
  );
}

export function BusinessesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { limit: 18 });
  const [search, setSearch] = useSearchField(params.q, (q) => update({ q }));
  const { data, loading, error, reload } = useQuery(
    (signal) => api.list('/storefront/businesses', { page: params.page, limit: params.limit, q: params.q || undefined, type: params.type || undefined }, { signal }),
    [params.page, params.q, params.type]
  );

  let results;
  if (error) results = <ErrorState error={error} onRetry={reload} />;
  else if (!data) results = <div className="grid grid--auto">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} height={170} style={{ borderRadius: 'var(--radius-xl)' }} />)}</div>;
  else if (data.items.length === 0) results = <EmptyState icon={Store} title="No businesses found" description="Try another search or category." />;
  else {
    results = (
      <>
        <div className="grid grid--auto" aria-busy={loading || undefined}>
          {data.items.map((business) => <BusinessCard key={business._id} business={business} />)}
        </div>
        <Pagination meta={data.meta} onPage={(page) => update({ page })} />
      </>
    );
  }

  return (
    <div className="stack stack--lg">
      <PageHeader title="Businesses" description="Find a kitchen, shop or service to order from." />
      <div className="browse-bar">
        <Input icon={Search} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search businesses" aria-label="Search businesses" />
        <div className="chips" role="group" aria-label="Business type">
          {BUSINESS_TYPES.map(({ value, label }) => <button key={value} type="button" className="chip" aria-pressed={(params.type || '') === value} onClick={() => update({ type: value })}>{label}</button>)}
        </div>
      </div>
      {results}
    </div>
  );
}

function ReportDialog({ business, onClose }) {
  const [message, setMessage] = useState('');
  const toast = useToast();
  const submit = async () => {
    try {
      await api.post('/me/reports', { businessId: business._id, message });
      toast.success('Report sent', 'The business has been notified.');
      onClose();
    } catch (error) {
      toast.fromError(error, 'Could not send report');
    }
  };
  return (
    <FormDialog open onClose={onClose} title={`Report ${business.name}`} description="Tell the business what went wrong. Reports are private." onSubmit={submit} submitLabel="Send report" disabled={!message.trim()}>
      <Field label="Message" required><Textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000} rows={5} /></Field>
    </FormDialog>
  );
}

/** "Open now · until 22:00" / "Closed · opens tomorrow 09:00". */
export function OpenBadge({ status }) {
  if (!status || status.alwaysOpen) return null;
  if (status.open) return <Badge tone="success" dot>Open now{status.closesAt ? ` · until ${status.closesAt}` : ''}</Badge>;
  return <Badge tone="danger" dot>Closed{status.opensAt ? ` · opens ${status.opensDay === 'today' ? '' : `${status.opensDay} `}${status.opensAt}` : ''}</Badge>;
}

export function BusinessStorePage() {
  const { slug } = useParams();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [reporting, setReporting] = useState(false);
  const { data, error, reload } = useQuery((signal) => api.get(`/storefront/businesses/${slug}`, null, { signal }), [slug], { keepPrevious: false });
  const todayHours = useMemo(() => data?.hours?.find((entry) => entry.day === new Date().getDay()), [data]);
  usePageTitle(data?.business.name);
  useBusinessTheme(data?.theme);

  if (error) return <ErrorState error={error} onRetry={reload} title={error.status === 404 ? 'Business not found' : undefined} />;
  if (!data) return <div className="stack"><Skeleton height={220} style={{ borderRadius: 'var(--radius-xl)' }} /><Skeleton height={40} width="40%" /><ProductGridSkeleton /></div>;

  const { business, openStatus } = data;
  const address = [business.address?.line1, business.address?.city].filter(Boolean).join(', ');
  return (
    <div className="stack stack--lg" dir={data.direction === 'rtl' ? 'rtl' : undefined}>
      <header>
        <div className="business-cover" style={{ '--avatar-bg': colorFor(business.name) }}>{business.coverUrl && <img src={assetUrl(business.coverUrl)} alt="" />}</div>
        <div className="business-head">
          <Avatar name={business.name} src={business.logoUrl} size="lg" square />
          <div className="business-head__text">
            <h1>{business.name}</h1>
            <div className="row">
              <Badge>{data.typeLabel}</Badge>
              {data.rating.count > 0 && <Badge><Star />{data.rating.average} ({data.rating.count})</Badge>}
              {!data.acceptingOrders && <Badge tone="warning">Not accepting orders</Badge>}
              <OpenBadge status={openStatus} />
              {todayHours && !todayHours.closed && <Badge><Clock />Today {todayHours.open}–{todayHours.close}</Badge>}
            </div>
          </div>
          <div className="row">
            {business.contact?.phone && <a className="btn btn--secondary" href={`tel:${business.contact.phone}`}><Phone aria-hidden="true" />Call</a>}
            <Button variant="ghost" icon={Flag} onClick={() => (isAuthenticated ? setReporting(true) : navigate(loginPath(location)))}>Report</Button>
          </div>
        </div>
      </header>
      {(business.description || address) && (
        <div className="stack stack--sm">
          {business.description && <p className="lead-text">{business.description}</p>}
          {address && <p className="row muted business-address"><MapPin size={16} aria-hidden="true" />{address}</p>}
        </div>
      )}

      {data.promotions.length > 0 && (
        <div className="rail">
          {data.promotions.map((promotion) => (
            <div key={promotion._id} className="promo">
              <strong>{promotion.title}</strong>
              {promotion.subtitle && <p>{promotion.subtitle}</p>}
              {promotion.coupon && <span className="promo__code"><TicketPercent aria-hidden="true" />Code {promotion.coupon.code}</span>}
            </div>
          ))}
        </div>
      )}

      {data.enforceHours && openStatus && !openStatus.open && (
        <Alert tone="warning" icon={Clock} title={`${business.name} is closed right now`}>
          {openStatus.opensAt ? `Orders open ${openStatus.opensDay} at ${openStatus.opensAt}. You can still browse the menu.` : 'You can still browse the menu.'}
        </Alert>
      )}
      <ProductBrowser businessId={business._id} showBusiness={false} categories={data.categories} />
      {reporting && <ReportDialog business={business} onClose={() => setReporting(false)} />}
    </div>
  );
}

/** Customer's saved products. */
export function SavedPage() {
  const favorites = useFavorites();
  const [open, setOpen] = useState(null);
  const { data, error, reload } = useQuery((signal) => api.get('/me/favorites', null, { signal }), [favorites.count]);
  const items = (data?.items || []).filter((product) => favorites.isSaved(product._id));

  let content;
  if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (!data) content = <ProductGridSkeleton count={4} />;
  else if (items.length === 0) content = <EmptyState icon={Heart} title="Nothing saved yet" description="Tap the heart on any dish or product to keep it here." action={<Button variant="primary" to="/">Discover</Button>} />;
  else content = <div className="grid grid--products">{items.map((product) => <ProductCard key={product._id} product={product} onOpen={setOpen} />)}</div>;

  return (
    <div className="stack">
      <PageHeader title="Saved" description="Dishes and products you saved for later." />
      {content}
      {open && <ProductDialog product={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
