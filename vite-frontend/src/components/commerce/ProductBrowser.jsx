import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Sparkles } from 'lucide-react';
import { api } from '../../api/client';
import { useListParams, useQuery, useSearchField } from '../../hooks';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState, Pagination } from '../ui/Display';
import { Input, Select } from '../ui/Field';
import { ProductCard, ProductGridSkeleton } from './ProductCard';
import { ProductDialog } from './ProductDialog';

const SORTS = [
  { value: '', label: 'Recommended' },
  { value: 'price', label: 'Price: low to high' },
  { value: '-price', label: 'Price: high to low' },
  { value: '-rating.average', label: 'Top rated' },
  { value: '-createdAt', label: 'Newest' }
];
const PRICE_LIMITS = [1000, 2500];
const NO_FILTERS = { category: '', maxPrice: '', featured: '' };

/** Searchable product grid. Search, filters, sort and paging live in the URL and run on the server. */
export function ProductBrowser({ businessId, showBusiness = true, categories = [] }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [params, update] = useListParams(searchParams, setSearchParams, { limit: 12, sort: '' });
  const [search, setSearch] = useSearchField(params.q, (q) => update({ q }));
  const [open, setOpen] = useState(null);

  const { data, loading, error, reload } = useQuery(
    (signal) =>
      api.list(
        '/storefront/products',
        {
          page: params.page,
          limit: params.limit,
          q: params.q || undefined,
          sort: params.sort || undefined,
          businessId,
          categoryId: params.category || undefined,
          maxPrice: params.maxPrice || undefined,
          featured: params.featured || undefined
        },
        { signal }
      ),
    [params.page, params.q, params.sort, params.category, params.maxPrice, params.featured, businessId]
  );

  const toggle = (key, value) => update({ [key]: params[key] === value ? '' : value });
  const filtered = Boolean(params.category || params.maxPrice || params.featured);

  let results;
  if (error) results = <ErrorState error={error} onRetry={reload} />;
  else if (!data) results = <ProductGridSkeleton />;
  else if (data.items.length === 0) {
    const narrowed = filtered || params.q;
    results = (
      <EmptyState
        icon={Search}
        title="No products found"
        description={narrowed ? 'Try a different search or clear the filters.' : 'Nothing is listed here yet. Check back soon.'}
        action={narrowed ? <Button onClick={() => { setSearch(''); update({ q: '', ...NO_FILTERS }); }}>Clear filters</Button> : null}
      />
    );
  } else {
    results = (
      <>
        <div className="grid grid--products" aria-busy={loading || undefined}>
          {data.items.map((product) => <ProductCard key={product._id} product={product} onOpen={setOpen} showBusiness={showBusiness} />)}
        </div>
        <Pagination meta={data.meta} onPage={(page) => { update({ page }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
      </>
    );
  }

  return (
    <div className="stack stack--lg">
      <div className="browse-bar">
        <Input icon={Search} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search dishes, products, tags…" aria-label="Search products" />
        <Select value={params.sort} onChange={(event) => update({ sort: event.target.value })} aria-label="Sort products" options={SORTS} />
        <div className="chips" role="group" aria-label="Filters">
          <button type="button" className="chip" aria-pressed={!filtered} onClick={() => update(NO_FILTERS)}>All</button>
          <button type="button" className="chip" aria-pressed={params.featured === 'true'} onClick={() => toggle('featured', 'true')}><Sparkles aria-hidden="true" />Featured</button>
          {categories.filter((category) => !category.parentId).map((category) => (
            <button key={category._id} type="button" className="chip" aria-pressed={params.category === category._id} onClick={() => toggle('category', category._id)}>{category.name}</button>
          ))}
          {PRICE_LIMITS.map((value) => (
            <button key={value} type="button" className="chip" aria-pressed={params.maxPrice === String(value)} onClick={() => toggle('maxPrice', String(value))}>Under {value.toLocaleString()}</button>
          ))}
        </div>
      </div>
      {results}
      {open && <ProductDialog product={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
