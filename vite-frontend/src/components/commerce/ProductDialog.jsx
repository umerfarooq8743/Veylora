import { useState } from 'react';
import { ChefHat, Clock, ShoppingCart } from 'lucide-react';
import { api } from '../../api/client';
import { useCart } from '../../app/providers/CartProvider';
import { useConfirm, useToast } from '../../app/providers/FeedbackProvider';
import { FavoriteButton } from '../../app/providers/FavoritesProvider';
import { useQuery } from '../../hooks';
import { activeVariants, cartBusiness, cartLine, unitPrice } from '../../utils/cart';
import { assetUrl } from '../../utils/format';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Alert, Badge } from '../ui/Display';
import { moneyFor, ProductImage, QuantityStepper } from './Commerce';

const MAX_PER_ADD = 99;

function ChipGroup({ legend, hint, children }) {
  return (
    <fieldset className="choice-group">
      <legend>{legend}{hint && <span className="subtle">{hint}</span>}</legend>
      <div className="chips chips--wrap">{children}</div>
    </fieldset>
  );
}

function Review({ review }) {
  return (
    <div className="review">
      <div className="row row--between">
        <strong>{review.customer.name}</strong>
        <span className="review__stars" role="img" aria-label={`${review.rating} of 5 stars`}>{'★'.repeat(review.rating)}<span>{'★'.repeat(5 - review.rating)}</span></span>
      </div>
      {review.comment && <p>{review.comment}</p>}
      {review.response?.text && <blockquote><strong>Response:</strong> {review.response.text}</blockquote>}
    </div>
  );
}

/** Product details with variant and option selection; adds to the persistent cart. */
export function ProductDialog({ product: summary, onClose }) {
  const { data: details, error } = useQuery((signal) => api.get(`/storefront/products/${summary._id}`, null, { signal }), [summary._id]);
  const product = details || summary;
  const cart = useCart();
  const toast = useToast();
  const confirm = useConfirm();
  const [chosenVariant, setChosenVariant] = useState(null);
  const [options, setOptions] = useState([]);
  const [quantity, setQuantity] = useState(1);
  const [picture, setPicture] = useState(0);

  const business = product.businessId;
  const money = moneyFor(business);
  const variants = activeVariants(product);
  const variantId = (variants.find((variant) => variant._id === chosenVariant) || variants[0])?._id || null;
  const groups = product.optionGroups || [];
  const missing = groups.find((group) => group.required && !group.options.some((option) => options.includes(option._id)));
  const unavailable = product.available === false || product.inStock === false;
  const images = product.images || [];
  const attributes = product.attributes || {};

  const toggleOption = (group, optionId) => {
    const groupIds = group.options.map((option) => option._id);
    const selected = options.filter((id) => groupIds.includes(id));
    if (selected.includes(optionId)) setOptions(options.filter((id) => id !== optionId));
    else if (group.maxSelect === 1) setOptions([...options.filter((id) => !groupIds.includes(id)), optionId]);
    else if (selected.length >= group.maxSelect) toast.info(`Choose up to ${group.maxSelect} for ${group.name}`);
    else setOptions([...options, optionId]);
  };

  const add = async () => {
    if (cart.business && cart.business._id !== business._id) {
      const replace = await confirm({
        title: 'Start a new cart?',
        description: `Your cart has items from ${cart.business.name}. Orders are placed with one business at a time.`,
        confirmLabel: 'Start new cart'
      });
      if (!replace) return;
    }
    cart.add(cartBusiness(product), cartLine(product, { variantId, options, quantity }));
    toast.success('Added to cart', `${quantity} × ${product.name}`);
    onClose();
  };

  let action = `Add · ${money(unitPrice(product, variantId, options) * quantity)}`;
  if (unavailable) action = 'Unavailable';
  else if (missing) action = `Choose ${missing.name}`;

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      className="product-dialog"
      title={product.name}
      description={business?.name}
      footer={
        <>
          <QuantityStepper label="Quantity" value={quantity} onChange={setQuantity} min={1} max={MAX_PER_ADD} />
          <FavoriteButton productId={product._id} size="md" />
          {/* The full product is needed first: it decides which options are required. */}
          <Button variant="primary" icon={ShoppingCart} onClick={add} disabled={!details || Boolean(missing) || unavailable}>{action}</Button>
        </>
      }
    >
      <div className="stack stack--lg">
        {error && <Alert tone="danger">{error.status === 404 ? 'This product is no longer available.' : error.message}</Alert>}
        {images.length > 0 && (
          <div className="gallery">
            <ProductImage className="gallery__main" src={images[picture]?.url} name={product.name} alt={images[picture]?.alt || product.name} />
            {images.length > 1 && (
              <div className="gallery__thumbs" role="group" aria-label="Product pictures">
                {images.map((image, index) => (
                  <button key={image.url} type="button" aria-pressed={index === picture} aria-label={`Show picture ${index + 1}`} onClick={() => setPicture(index)}>
                    <img src={assetUrl(image.url)} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {product.description && <p className="lead-text">{product.description}</p>}
        {(product.chef?.name || attributes.prepTimeMinutes || attributes.servingSize || attributes.dietaryLabels?.length > 0) && (
          <div className="row">
            {product.chef?.name && <Badge><ChefHat />By {product.chef.name}</Badge>}
            {(attributes.dietaryLabels || []).map((label) => <Badge key={label} tone="success">{label}</Badge>)}
            {attributes.prepTimeMinutes && <Badge><Clock />{attributes.prepTimeMinutes} min</Badge>}
            {attributes.servingSize && <Badge>Serves {attributes.servingSize}</Badge>}
          </div>
        )}
        {attributes.allergens?.length > 0 && <Alert tone="warning" title="Allergens">{attributes.allergens.join(', ')}</Alert>}

        {variants.length > 0 && (
          <ChipGroup legend="Choose an option">
            {variants.map((variant) => (
              <button key={variant._id} type="button" className="chip chip--lg" aria-pressed={variantId === variant._id} onClick={() => setChosenVariant(variant._id)}>
                {variant.name}<span className="tabular">{money(variant.price)}</span>
              </button>
            ))}
          </ChipGroup>
        )}
        {groups.map((group) => (
          <ChipGroup key={group._id} legend={group.name} hint={`${group.required ? 'Required' : 'Optional'} · up to ${group.maxSelect}`}>
            {group.options.map((option) => (
              <button key={option._id} type="button" className="chip chip--lg" aria-pressed={options.includes(option._id)} onClick={() => toggleOption(group, option._id)}>
                {option.name}{option.priceDelta > 0 && <span className="tabular">+{money(option.priceDelta)}</span>}
              </button>
            ))}
          </ChipGroup>
        ))}
        {attributes.ingredients?.length > 0 && <p className="muted"><strong>Ingredients:</strong> {attributes.ingredients.join(', ')}</p>}
        {details?.reviews?.length > 0 && (
          <section className="stack">
            <h3 className="section-title">Reviews</h3>
            {details.reviews.slice(0, 5).map((review) => <Review key={review._id} review={review} />)}
          </section>
        )}
      </div>
    </Dialog>
  );
}
