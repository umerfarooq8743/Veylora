import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChefHat, Clock, ImageOff, MapPin, Search, ShoppingCart, Sparkles, Star, Store, TicketPercent, Phone, Flag, ShieldCheck, Banknote, HeartHandshake, Plus, Heart } from 'lucide-react';
import { api } from '../../api/client';
import { useQuery, useDebounced, useListParams } from '../../hooks';
import { useCart } from '../../app/providers/CartProvider';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast, useConfirm } from '../../app/providers/FeedbackProvider';
import { brandStyle } from '../../app/providers/ThemeProvider';
import { FavoriteButton, useFavorites } from '../../app/providers/FavoritesProvider';
import { Button } from '../../components/ui/Button';
import { Input, Select, Field, Textarea } from '../../components/ui/Field';
import { Avatar, Badge, EmptyState, ErrorState, Pagination, Skeleton, Alert } from '../../components/ui/Display';
import { Dialog } from '../../components/ui/Dialog';
import { assetUrl, colorFor, formatMoney } from '../../utils/format';

const money = (product, value) => formatMoney(value, product.businessId?.currency || 'PKR', product.businessId?.locale || 'en-PK');

export function ProductCard({ product, onOpen, showBusiness = true }) {
  const image = product.images?.[0]?.url;
  const fromPrice = product.variants?.length ? Math.min(...product.variants.filter((v) => v.active !== false).map((v) => v.price)) : product.price;
  return (
    <div className="product-card-wrap">
    <FavoriteButton productId={product._id} className="product-card__fav" />
    <button type="button" className="card card--interactive product-card" onClick={() => onOpen(product)} aria-label={`${product.name}, ${money(product, fromPrice)}`}>
      <div className="product-card__media" style={{ '--avatar-bg': colorFor(product.name) }}>
        {image ? (
          <img src={assetUrl(image)} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.dataset.failed = 'true'; }} />
        ) : (
          <div className="product-card__placeholder"><ImageOff aria-hidden="true" /></div>
        )}
        <div className="product-card__badges">
          {product.featured && <Badge><Sparkles />Featured</Badge>}
          {!product.inStock && <Badge tone="danger">Sold out</Badge>}
        </div>
        <span className="product-card__price">
          {product.variants?.length ? 'From ' : ''}{money(product, fromPrice)}
          {product.compareAtPrice > product.price && <s>{money(product, product.compareAtPrice)}</s>}
        </span>
        <span className="product-card__add" aria-hidden="true"><Plus /></span>
      </div>
      <div className="product-card__body">
        <div className="row row--between row--nowrap" style={{ gap: 8 }}>
          <div className="product-card__title truncate">{product.name}</div>
          {product.rating?.count > 0 && <span className="stars"><Star aria-hidden="true" />{product.rating.average.toFixed(1)}</span>}
        </div>
        <div className="product-card__meta">
          {showBusiness && product.businessId?.name && <span className="row" style={{ gap: 4 }}><Store aria-hidden="true" />{product.businessId.name}</span>}
          {product.attributes?.prepTimeMinutes && <span className="row" style={{ gap: 4 }}><Clock aria-hidden="true" />{product.attributes.prepTimeMinutes} min</span>}
          {product.categoryId?.name && <span>{product.categoryId.name}</span>}
        </div>
        {product.description && <p className="product-card__desc">{product.description}</p>}
      </div>
    </button>
    </div>
  );
}

/** Business tile with a colour cover generated from the name (or the real cover image). */
export function BusinessCard({ business }) {
  return (
    <Link to={`/store/${business.slug}`} className="card card--interactive biz-card">
      <div className="biz-card__cover" style={{ '--avatar-bg': business.coverUrl ? `center / cover url(${assetUrl(business.coverUrl)})` : colorFor(business.name) }} />
      <div className="biz-card__body">
        <Avatar name={business.name} src={business.logoUrl} size="lg" square />
        <div style={{ minWidth: 0 }}>
          <strong className="truncate">{business.name}</strong>
          <span>{business.typeLabel}{business.address?.city ? ` · ${business.address.city}` : ''}</span>
        </div>
      </div>
    </Link>
  );
}

function ProductGridSkeleton({ count = 8 }) {
  return (
    <div className="grid grid--auto">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="card" style={{ overflow: 'hidden' }}>
          <Skeleton height={180} style={{ borderRadius: 0 }} />
          <div className="stack stack--sm" style={{ padding: 16 }}>
            <Skeleton width="70%" />
            <Skeleton width="40%" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Product details with variant/option selection; adds to the persistent cart. */
export function ProductDialog({ product: summary, onClose }) {
  const { data: product } = useQuery((signal) => api.get(`/storefront/products/${summary._id}`, null, { signal }), [summary._id]);
  const full = product || summary;
  const cart = useCart();
  const toast = useToast();
  const confirm = useConfirm();
  const activeVariants = (full.variants || []).filter((variant) => variant.active !== false);
  const [variantId, setVariantId] = useState(activeVariants[0]?._id || '');
  const [options, setOptions] = useState([]);
  const [quantity, setQuantity] = useState(1);
  const business = full.businessId;

  const variant = activeVariants.find((item) => item._id === variantId);
  const optionTotal = (full.optionGroups || []).flatMap((group) => group.options).filter((option) => options.includes(option._id)).reduce((sum, option) => sum + (option.priceDelta || 0), 0);
  const unit = (variant ? variant.price : full.price) + optionTotal;
  const missing = (full.optionGroups || []).filter((group) => group.required && !group.options.some((option) => options.includes(option._id)));

  const toggleOption = (group, optionId) => {
    const groupIds = group.options.map((option) => option._id);
    const selected = options.filter((id) => groupIds.includes(id));
    if (selected.includes(optionId)) return setOptions(options.filter((id) => id !== optionId));
    if (group.maxSelect === 1) return setOptions([...options.filter((id) => !groupIds.includes(id)), optionId]);
    if (selected.length >= group.maxSelect) return toast.info(`Choose up to ${group.maxSelect} for ${group.name}`);
    return setOptions([...options, optionId]);
  };

  const add = async () => {
    if (cart.business && cart.business._id !== business._id) {
      const ok = await confirm({
        title: 'Start a new cart?',
        description: `Your cart has items from ${cart.business.name}. Orders are placed with one business at a time.`,
        confirmLabel: 'Start new cart'
      });
      if (!ok) return;
    }
    const optionLabels = (full.optionGroups || []).flatMap((group) => group.options.filter((option) => options.includes(option._id)).map((option) => option.name));
    cart.add(
      { _id: business._id, name: business.name, slug: business.slug, currency: business.currency, locale: business.locale },
      { productId: full._id, name: full.name, imageUrl: full.images?.[0]?.url || '', variantId: variant?._id || null, variantName: variant?.name || '', options, optionLabels, quantity, priceHint: unit }
    );
    toast.success('Added to cart', `${quantity} × ${full.name}`);
    onClose();
  };

  const image = full.images?.[0]?.url;
  const unavailable = full.available === false || full.inStock === false;
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={full.name}
      description={business?.name}
      footer={
        <>
          <div className="qty" role="group" aria-label="Quantity">
            <button type="button" onClick={() => setQuantity(Math.max(1, quantity - 1))} disabled={quantity <= 1} aria-label="Decrease quantity">−</button>
            <output aria-live="polite">{quantity}</output>
            <button type="button" onClick={() => setQuantity(Math.min(99, quantity + 1))} aria-label="Increase quantity">+</button>
          </div>
          <FavoriteButton productId={full._id} size="md" />
          <Button variant="primary" icon={ShoppingCart} onClick={add} disabled={missing.length > 0 || unavailable}>
            {unavailable ? 'Unavailable' : `Add · ${money(full, unit * quantity)}`}
          </Button>
        </>
      }
    >
      <div className="stack">
        {image && <img src={assetUrl(image)} alt={full.images[0].alt || full.name} style={{ width: '100%', maxHeight: 320, objectFit: 'cover', borderRadius: 'var(--radius-lg)' }} />}
        {full.description && <p className="muted">{full.description}</p>}
        <div className="row">
          {full.chef?.name && <Badge><ChefHat />By {full.chef.name}</Badge>}
          {(full.attributes?.dietaryLabels || []).map((label) => <Badge key={label} tone="success">{label}</Badge>)}
          {full.attributes?.prepTimeMinutes && <Badge><Clock />{full.attributes.prepTimeMinutes} min</Badge>}
          {full.attributes?.servingSize && <Badge>Serves {full.attributes.servingSize}</Badge>}
        </div>
        {full.attributes?.allergens?.length > 0 && <Alert tone="warning" title="Allergens">{full.attributes.allergens.join(', ')}</Alert>}
        {full.attributes?.ingredients?.length > 0 && <p style={{ fontSize: 'var(--text-sm)' }}><strong>Ingredients:</strong> <span className="muted">{full.attributes.ingredients.join(', ')}</span></p>}

        {activeVariants.length > 0 && (
          <fieldset className="stack stack--sm" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="section-title">Choose an option</legend>
            <div className="chips">
              {activeVariants.map((item) => (
                <button key={item._id} type="button" className="chip" aria-pressed={variantId === item._id} onClick={() => setVariantId(item._id)}>
                  {item.name} · {money(full, item.price)}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {(full.optionGroups || []).map((group) => (
          <fieldset key={group._id} className="stack stack--sm" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="section-title">
              {group.name} <span className="subtle" style={{ fontWeight: 400, fontSize: 'var(--text-sm)' }}>{group.required ? 'Required' : 'Optional'} · up to {group.maxSelect}</span>
            </legend>
            <div className="chips" style={{ flexWrap: 'wrap' }}>
              {group.options.map((option) => (
                <button key={option._id} type="button" className="chip" aria-pressed={options.includes(option._id)} onClick={() => toggleOption(group, option._id)}>
                  {option.name}{option.priceDelta > 0 && ` +${money(full, option.priceDelta)}`}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
        {product?.reviews?.length > 0 && (
          <div className="stack stack--sm">
            <h3 className="section-title">Reviews</h3>
            {product.reviews.slice(0, 5).map((review) => (
              <div key={review._id} className="card card--pad" style={{ padding: 'var(--space-3) var(--space-4)' }}>
                <div className="row row--between"><strong style={{ fontSize: 'var(--text-sm)' }}>{review.customer.name}</strong><span aria-label={`${review.rating} of 5 stars`}>{'★'.repeat(review.rating)}<span className="subtle">{'★'.repeat(5 - review.rating)}</span></span></div>
                {review.comment && <p className="muted" style={{ fontSize: 'var(--text-sm)', marginTop: 4 }}>{review.comment}</p>}
                {review.response?.text && <p style={{ fontSize: 'var(--text-sm)', marginTop: 6, paddingLeft: 10, borderLeft: '2px solid var(--brand)' }}><strong>Response:</strong> {review.response.text}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function ProductBrowser({ businessId, showBusiness = true, categories = [] }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { limit: 12, sort: '' });
  const [search, setSearch] = useState(params.q);
  const debounced = useDebounced(search, 300);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    if (debounced !== params.q) update({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const { data, loading, error, reload } = useQuery(
    (signal) => api.list('/storefront/products', { page: params.page, limit: params.limit, q: params.q || undefined, sort: params.sort || undefined, businessId, categoryId: params.category || undefined, maxPrice: params.maxPrice || undefined, featured: params.featured || undefined }, { signal }),
    [params.page, params.q, params.sort, params.category, params.maxPrice, params.featured, businessId]
  );

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: 'stretch' }}>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <Input icon={Search} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search dishes, products, tags…" aria-label="Search products" />
        </div>
        <div style={{ width: 'min(200px, 100%)' }}>
          <Select value={params.sort} onChange={(event) => update({ sort: event.target.value })} aria-label="Sort products">
            <option value="">Recommended</option>
            <option value="price">Price: low to high</option>
            <option value="-price">Price: high to low</option>
            <option value="-rating.average">Top rated</option>
            <option value="-createdAt">Newest</option>
          </Select>
        </div>
      </div>
      <div className="chips">
        <button type="button" className="chip" aria-pressed={!params.category && !params.featured} onClick={() => update({ category: '', featured: '' })}>All</button>
        <button type="button" className="chip" aria-pressed={params.featured === 'true'} onClick={() => update({ featured: params.featured === 'true' ? '' : 'true' })}><Sparkles />Featured</button>
        {categories.filter((category) => !category.parentId).map((category) => (
          <button key={category._id} type="button" className="chip" aria-pressed={params.category === category._id} onClick={() => update({ category: params.category === category._id ? '' : category._id })}>{category.name}</button>
        ))}
        {[1000, 2500].map((value) => (
          <button key={value} type="button" className="chip" aria-pressed={params.maxPrice === String(value)} onClick={() => update({ maxPrice: params.maxPrice === String(value) ? '' : String(value) })}>Under {value.toLocaleString()}</button>
        ))}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <ProductGridSkeleton />
      ) : data.items.length === 0 ? (
        <EmptyState icon={Search} title="No products found" description="Try a different search or clear the filters." action={<Button onClick={() => { setSearch(''); update({ q: '', category: '', maxPrice: '', featured: '' }); }}>Clear filters</Button>} />
      ) : (
        <>
          <div className="grid grid--auto" aria-busy={loading || undefined} style={{ opacity: loading ? 0.6 : 1, transition: 'opacity 160ms' }}>
            {data.items.map((product) => <ProductCard key={product._id} product={product} onOpen={setOpen} showBusiness={showBusiness} />)}
          </div>
          <div className="card"><Pagination meta={data.meta} onPage={(page) => { update({ page }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} /></div>
        </>
      )}
      {open && <ProductDialog product={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function DiscoverPage() {
  const { isAuthenticated } = useAuth();
  const { data: businesses } = useQuery((signal) => api.list('/storefront/businesses', { limit: 8 }, { signal }), []);
  const { data: highlights } = useQuery((signal) => api.list('/storefront/products', { limit: 3, sort: '-rating.average' }, { signal }), []);
  const showcase = (highlights?.items || []).filter((product) => product.images?.[0]?.url).slice(0, 3);
  return (
    <div className="stack stack--lg">
      <section className="hero hero--split">
        <div className="hero__copy">
          <span className="hero__eyebrow"><Sparkles size={16} />Fresh from local businesses</span>
          <h1 className="hero__title">Everything local, <span className="text-gradient">in one place.</span></h1>
          <p className="hero__text">Order home-cooked meals, groceries and more from independent businesses near you — or run your own on Veylora.</p>
          <div className="row" style={{ marginTop: 'var(--space-6)' }}>
            <Button variant="primary" size="lg" to="/businesses" icon={Store}>Browse businesses</Button>
            <Button size="lg" to={isAuthenticated ? '/start' : '/register?intent=sell'}>Start selling</Button>
          </div>
          <ul className="hero__trust list-plain">
            <li><ShieldCheck aria-hidden="true" />Prices verified at checkout</li>
            <li><Banknote aria-hidden="true" />Pay cash on delivery</li>
            <li><HeartHandshake aria-hidden="true" />Independent local sellers</li>
          </ul>
        </div>
        {showcase.length > 0 && (
          <div className="hero__art" aria-hidden="true">
            {showcase.map((product, index) => (
              <div key={product._id} className={`hero__card hero__card--${index + 1}`}>
                <img src={assetUrl(product.images[0].url)} alt="" loading="lazy" />
                <div className="hero__card-body">
                  <strong className="truncate">{product.name}</strong>
                  <span>{money(product, product.price)}{product.rating?.count > 0 && <> · ★ {product.rating.average.toFixed(1)}</>}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {businesses?.items?.length > 0 && (
        <section className="stack">
          <div className="row row--between">
            <div><h2 className="section-title">Businesses</h2><p className="section-subtitle">Independent sellers on Veylora</p></div>
            <Button variant="ghost" to="/businesses">See all</Button>
          </div>
          <div className="chips" style={{ gap: 'var(--space-3)' }}>
            {businesses.items.map((business) => <BusinessCard key={business._id} business={business} />)}
          </div>
        </section>
      )}

      <section className="stack">
        <div><h2 className="section-title">Discover</h2><p className="section-subtitle">Search and filters run on the server across every page of results.</p></div>
        <ProductBrowser />
      </section>
    </div>
  );
}

export function BusinessesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { limit: 18 });
  const [search, setSearch] = useState(params.q);
  const debounced = useDebounced(search, 300);
  useEffect(() => {
    if (debounced !== params.q) update({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  const { data, loading, error, reload } = useQuery((signal) => api.list('/storefront/businesses', { page: params.page, limit: params.limit, q: params.q || undefined, type: params.type || undefined }, { signal }), [params.page, params.q, params.type]);
  const types = [['', 'All'], ['home_chef', 'Home chefs'], ['restaurant', 'Restaurants'], ['cloud_kitchen', 'Cloud kitchens'], ['grocery', 'Grocery'], ['retail', 'Retail'], ['services', 'Services']];
  return (
    <div className="stack">
      <div><h1 className="page-header__title">Businesses</h1><p className="page-header__description">Find a kitchen, shop or service to order from.</p></div>
      <Input icon={Search} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search businesses" aria-label="Search businesses" />
      <div className="chips">
        {types.map(([value, label]) => <button key={value} type="button" className="chip" aria-pressed={(params.type || '') === value} onClick={() => update({ type: value })}>{label}</button>)}
      </div>
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? (
        <div className="grid grid--auto">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} height={88} />)}</div>
      ) : data.items.length === 0 ? (
        <EmptyState icon={Store} title="No businesses found" description="Try another search or category." />
      ) : (
        <>
          <div className="grid grid--auto">
            {data.items.map((business) => <BusinessCard key={business._id} business={business} />)}
          </div>
          <div className="card"><Pagination meta={data.meta} onPage={(page) => update({ page })} /></div>
        </>
      )}
    </div>
  );
}

function ReportDialog({ business, onClose }) {
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const toast = useToast();
  const submit = async () => {
    setPending(true);
    try {
      await api.post('/me/reports', { businessId: business._id, message });
      toast.success('Report sent', 'The business has been notified.');
      onClose();
    } catch (error) {
      toast.fromError(error, 'Could not send report');
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={`Report ${business.name}`} description="Tell the business what went wrong. Reports are private." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={pending} disabled={!message.trim()} onClick={submit}>Send report</Button></>}>
      <Field label="Message" required><Textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000} rows={5} /></Field>
    </Dialog>
  );
}

export function BusinessStorePage() {
  const { slug } = useParams();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [reporting, setReporting] = useState(false);
  const { data, loading, error, reload } = useQuery((signal) => api.get(`/storefront/businesses/${slug}`, null, { signal }), [slug]);
  const todayHours = useMemo(() => data?.hours?.find((entry) => entry.day === new Date().getDay()), [data]);

  if (error) return <ErrorState error={error} onRetry={reload} title={error.status === 404 ? 'Business not found' : undefined} />;
  if (loading || !data) return <div className="stack"><Skeleton height={220} /><Skeleton height={40} width="40%" /><ProductGridSkeleton /></div>;
  const { business } = data;

  return (
    <div className="stack stack--lg" style={brandStyle(data.theme)} dir={data.direction === 'rtl' ? 'rtl' : undefined}>
      <div>
        <div className="business-cover" style={{ '--avatar-bg': colorFor(business.name) }}>{business.coverUrl && <img src={assetUrl(business.coverUrl)} alt="" />}</div>
        <div className="business-head">
          <Avatar name={business.name} src={business.logoUrl} size="lg" square />
          <div style={{ flex: 1, minWidth: 220, paddingBottom: 4 }}>
            <h1 style={{ fontSize: 'var(--text-2xl)' }}>{business.name}</h1>
            <div className="row" style={{ gap: 'var(--space-2)', marginTop: 6 }}>
              <Badge>{data.typeLabel}</Badge>
              {data.rating.count > 0 && <Badge><Star />{data.rating.average} ({data.rating.count})</Badge>}
              {!data.acceptingOrders && <Badge tone="warning">Not accepting orders</Badge>}
              <OpenBadge status={data.openStatus} />
              {todayHours && !todayHours.closed && <Badge><Clock />Today {todayHours.open}–{todayHours.close}</Badge>}
            </div>
          </div>
          <div className="row">
            {business.contact?.phone && <Button icon={Phone} to={`tel:${business.contact.phone}`} onClick={(event) => { event.preventDefault(); window.location.href = `tel:${business.contact.phone}`; }}>Call</Button>}
            <Button variant="ghost" icon={Flag} onClick={() => (isAuthenticated ? setReporting(true) : navigate(`/login?next=/store/${slug}`))}>Report</Button>
          </div>
        </div>
      </div>
      {business.description && <p className="muted" style={{ maxWidth: 720 }}>{business.description}</p>}
      {(business.address?.line1 || business.address?.city) && <p className="row muted" style={{ gap: 6, fontSize: 'var(--text-sm)' }}><MapPin size={16} />{[business.address.line1, business.address.city].filter(Boolean).join(', ')}</p>}

      {data.promotions.length > 0 && (
        <div className="chips" style={{ gap: 'var(--space-3)' }}>
          {data.promotions.map((promotion) => (
            <div key={promotion._id} className="card card--pad" style={{ minWidth: 260, background: 'linear-gradient(135deg, var(--brand-soft), var(--accent-soft))', border: 0 }}>
              <strong>{promotion.title}</strong>
              {promotion.subtitle && <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>{promotion.subtitle}</p>}
              {promotion.coupon && <Badge tone="accent"><TicketPercent />Code {promotion.coupon.code}</Badge>}
            </div>
          ))}
        </div>
      )}

      {data.enforceHours && data.openStatus && !data.openStatus.open && (
        <Alert tone="warning" icon={Clock} title={`${business.name} is closed right now`}>
          {data.openStatus.opensAt ? `Orders open ${data.openStatus.opensDay === 'today' ? 'today' : data.openStatus.opensDay} at ${data.openStatus.opensAt}. You can still browse the menu.` : 'You can still browse the menu.'}
        </Alert>
      )}
      <ProductBrowser businessId={business._id} showBusiness={false} categories={data.categories} />
      {reporting && <ReportDialog business={business} onClose={() => setReporting(false)} />}
    </div>
  );
}

/** "Open now · until 22:00" / "Closed · opens tomorrow 09:00". */
export function OpenBadge({ status }) {
  if (!status || status.alwaysOpen) return null;
  if (status.open) return <Badge tone="success" dot>Open now{status.closesAt ? ` · until ${status.closesAt}` : ''}</Badge>;
  return <Badge tone="danger" dot>Closed{status.opensAt ? ` · opens ${status.opensDay === 'today' ? '' : `${status.opensDay} `}${status.opensAt}` : ''}</Badge>;
}

/** Customer's saved products. */
export function SavedPage() {
  const favorites = useFavorites();
  const [open, setOpen] = useState(null);
  const { data, loading, error, reload } = useQuery((signal) => api.get('/me/favorites', null, { signal }), [favorites?.count]);
  const items = (data?.items || []).filter((product) => favorites?.isSaved(product._id));
  return (
    <div className="stack">
      <div>
        <h1 className="page-header__title">Saved</h1>
        <p className="page-header__description">Dishes and products you saved for later.</p>
      </div>
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <ProductGridSkeleton count={4} /> : items.length === 0 ? (
        <EmptyState icon={Heart} title="Nothing saved yet" description="Tap the heart on any dish or product to keep it here." action={<Button variant="primary" to="/">Discover</Button>} />
      ) : (
        <div className="grid grid--auto">
          {items.map((product) => <ProductCard key={product._id} product={product} onOpen={setOpen} />)}
        </div>
      )}
      {open && <ProductDialog product={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
