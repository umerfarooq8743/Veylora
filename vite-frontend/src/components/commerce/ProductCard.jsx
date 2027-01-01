import { Clock, Plus, Sparkles, Star, Store } from 'lucide-react';
import { FavoriteButton } from '../../app/providers/FavoritesProvider';
import { activeVariants, startingPrice } from '../../utils/cart';
import { Badge, Skeleton } from '../ui/Display';
import { moneyFor, ProductImage } from './Commerce';

export function ProductCard({ product, onOpen, showBusiness = true }) {
  const money = moneyFor(product.businessId);
  const price = money(startingPrice(product));
  const hasVariants = activeVariants(product).length > 1;
  const soldOut = product.inStock === false;
  return (
    <div className="product-card-wrap">
      <FavoriteButton productId={product._id} className="product-card__fav" />
      <button type="button" className="product-card" data-sold-out={soldOut || undefined} onClick={() => onOpen(product)} aria-label={`${product.name}, ${price}${soldOut ? ', sold out' : ''}`}>
        <div className="product-card__media">
          <ProductImage src={product.images?.[0]?.url} name={product.name} />
          <div className="product-card__badges">
            {soldOut && <Badge tone="danger">Sold out</Badge>}
            {product.featured && !soldOut && <Badge><Sparkles />Featured</Badge>}
          </div>
          <span className="product-card__add" aria-hidden="true"><Plus /></span>
        </div>
        <div className="product-card__body">
          <div className="product-card__head">
            <span className="product-card__title">{product.name}</span>
            <span className="product-card__price">
              {hasVariants && <small>From</small>}{price}
              {product.compareAtPrice > product.price && <s>{money(product.compareAtPrice)}</s>}
            </span>
          </div>
          {product.description && <p className="product-card__desc">{product.description}</p>}
          <div className="product-card__meta">
            {product.rating?.count > 0 && <span className="stars"><Star aria-hidden="true" />{product.rating.average.toFixed(1)}</span>}
            {showBusiness && product.businessId?.name && <span><Store aria-hidden="true" />{product.businessId.name}</span>}
            {product.attributes?.prepTimeMinutes && <span><Clock aria-hidden="true" />{product.attributes.prepTimeMinutes} min</span>}
            {!showBusiness && product.categoryId?.name && <span>{product.categoryId.name}</span>}
          </div>
        </div>
      </button>
    </div>
  );
}

export function ProductGridSkeleton({ count = 8 }) {
  return (
    <div className="grid grid--products" aria-busy="true" aria-label="Loading products">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="stack stack--sm">
          <Skeleton height="auto" style={{ aspectRatio: '4 / 3', borderRadius: 'var(--radius-xl)' }} />
          <Skeleton width="70%" />
          <Skeleton width="40%" />
        </div>
      ))}
    </div>
  );
}
