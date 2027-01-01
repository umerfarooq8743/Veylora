import { addLine, cartBusiness, cartLine, checkoutKeys, EMPTY_CART, lineKey, matchOrderItem, setLineQuantity, startingPrice, toRequestItems, unitPrice } from '../utils/cart';
import { brandVars, contrast, luminance, readableOn } from '../utils/brand';
import { moveFocus } from '../utils/keyboard';
import { loginPath, safeNextPath } from '../utils/navigation';
import { happyPath } from '../utils/workflow';

const pizza = {
  _id: 'p1',
  name: 'Pizza',
  price: 900,
  available: true,
  images: [{ url: '/uploads/pizza.webp' }],
  businessId: { _id: 'b1', name: 'Kitchen', slug: 'kitchen', currency: 'PKR', locale: 'en-PK', ownerId: 'private' },
  variants: [
    { _id: 'small', name: 'Small', price: 700 },
    { _id: 'large', name: 'Large', price: 1400 },
    { _id: 'old', name: 'Family', price: 100, active: false }
  ],
  optionGroups: [
    { name: 'Crust', options: [{ _id: 'thin', name: 'Thin', priceDelta: 0 }, { _id: 'cheese', name: 'Stuffed', priceDelta: 250 }] },
    { name: 'Extras', options: [{ _id: 'olives', name: 'Olives', priceDelta: 80 }, { _id: 'dip', name: 'Dip' }] }
  ]
};
const plain = { _id: 'p2', name: 'Lassi', price: 200, available: true };

describe('cart prices', () => {
  it('starts from the cheapest variant that is for sale', () => {
    expect(startingPrice(pizza)).toBe(700);
    expect(startingPrice(plain)).toBe(200);
    expect(startingPrice({ ...pizza, variants: [{ _id: 'x', name: 'X', price: 5, active: false }] })).toBe(900);
  });

  it('adds option prices to the chosen variant', () => {
    expect(unitPrice(pizza, 'large', ['cheese', 'olives'])).toBe(1730);
    expect(unitPrice(pizza, 'small', ['dip'])).toBe(700);
    expect(unitPrice(plain, null)).toBe(200);
  });

  it('ignores a retired variant and unknown options', () => {
    expect(unitPrice(pizza, 'old', ['nope'])).toBe(900);
  });
});

describe('cart lines', () => {
  it('keeps only what the cart needs to show', () => {
    expect(cartBusiness(pizza)).toEqual({ _id: 'b1', name: 'Kitchen', slug: 'kitchen', currency: 'PKR', locale: 'en-PK' });
    expect(cartLine(pizza, { variantId: 'large', options: ['olives', 'cheese', 'gone'], quantity: 2 })).toEqual({
      productId: 'p1', name: 'Pizza', imageUrl: '/uploads/pizza.webp', variantId: 'large', variantName: 'Large', options: ['cheese', 'olives'], optionLabels: ['Stuffed', 'Olives'], quantity: 2, priceHint: 1730
    });
    expect(cartLine(plain)).toMatchObject({ imageUrl: '', variantId: null, variantName: '', options: [], quantity: 1, priceHint: 200 });
  });

  it('treats the same choices in another order as the same line', () => {
    expect(lineKey({ productId: 'p', options: ['b', 'a'] })).toBe(lineKey({ productId: 'p', variantId: null, options: ['a', 'b'] }));
    expect(lineKey({ productId: 'p', variantId: 'v' })).not.toBe(lineKey({ productId: 'p' }));
  });

  it('merges, limits and removes without changing the old cart', () => {
    const business = cartBusiness(pizza);
    const one = addLine(EMPTY_CART, business, cartLine(plain));
    const many = addLine(one, business, cartLine(plain, { quantity: 2000 }));
    expect(one.items[0].quantity).toBe(1);
    expect(many.items).toHaveLength(1);
    expect(many.items[0].quantity).toBe(999);
    expect(EMPTY_CART.items).toEqual([]);

    const { key } = many.items[0];
    expect(setLineQuantity(many, key, 5000).items[0].quantity).toBe(999);
    expect(setLineQuantity(many, key, 3).items[0].quantity).toBe(3);
    expect(setLineQuantity(many, key, -1).items).toEqual([]);
    expect(setLineQuantity(many, 'other', 1)).toEqual(many);
  });

  it('sends the API ids and quantities only, never prices', () => {
    const cart = addLine(EMPTY_CART, cartBusiness(pizza), cartLine(pizza, { variantId: 'small' }));
    expect(toRequestItems(cart.items)).toEqual([{ productId: 'p1', variantId: 'small', options: [], quantity: 1 }]);
  });
});

describe('ordering again', () => {
  const ordered = { name: 'Pizza', variantId: 'small', variantName: 'Small', options: [{ group: 'Crust', name: 'Stuffed' }, { group: 'Crust', name: 'Discontinued' }, { group: 'Gone', name: 'Dip' }], quantity: 3 };

  it('matches the variant and the options that still exist', () => {
    expect(matchOrderItem(pizza, ordered)).toMatchObject({ variantId: 'small', options: ['cheese'], quantity: 3, priceHint: 950 });
  });

  it('finds a re-created variant by its name', () => {
    expect(matchOrderItem(pizza, { ...ordered, variantId: 'deleted-id', variantName: 'Large' })).toMatchObject({ variantId: 'large' });
  });

  it('skips what cannot be bought any more', () => {
    expect(matchOrderItem({ ...pizza, available: false }, ordered)).toBeNull();
    expect(matchOrderItem(pizza, { ...ordered, variantId: 'old', variantName: 'Family' })).toBeNull();
  });
});

describe('checkout keys', () => {
  const setup = (initial) => {
    const values = new Map(initial);
    let count = 0;
    const storage = { getItem: (name) => values.get(name) ?? null, setItem: (name, value) => values.set(name, value), removeItem: (name) => values.delete(name) };
    return checkoutKeys(storage, () => `key-${++count}`);
  };

  it('reuses the key for a retry of the same order', () => {
    const keys = setup();
    expect(keys.for({ items: [1], notes: '' })).toBe('key-1');
    expect(keys.for({ items: [1], notes: '' })).toBe('key-1');
  });

  it('creates a new key when anything in the order changes', () => {
    const keys = setup();
    keys.for({ items: [1] });
    expect(keys.for({ items: [1, 2] })).toBe('key-2');
  });

  it('creates a new key after a finished checkout or unreadable storage', () => {
    const keys = setup([['veylora.checkout.attempt', '{broken']]);
    expect(keys.for('order')).toBe('key-1');
    keys.clear();
    expect(keys.for('order')).toBe('key-2');
  });
});

describe('returning after sign-in', () => {
  it.each(['/checkout', '/orders?page=2', '/'])('accepts the in-app path %s', (path) => {
    expect(safeNextPath(new URLSearchParams({ next: path }))).toBe(path);
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', 'checkout', ''])('ignores %j', (path) => {
    expect(safeNextPath(new URLSearchParams({ next: path }))).toBeNull();
  });

  it('round-trips a location with its query', () => {
    const link = loginPath({ pathname: '/store/a', search: '?q=x&page=2' });
    expect(safeNextPath(link.split('?')[1])).toBe('/store/a?q=x&page=2');
    expect(safeNextPath('')).toBeNull();
  });
});

describe('order progress', () => {
  it('shows the steps an order really took, even after a shortcut', () => {
    const history = [{ status: 'pending' }, { status: 'preparing' }];
    const workflow = { transitions: { pending: ['confirmed', 'preparing'], confirmed: ['preparing'], preparing: ['ready'], ready: ['completed'] } };
    expect(happyPath(workflow, 'pickup', { status: 'preparing', history })).toEqual(['pending', 'preparing', 'ready', 'completed']);
  });

  it('stops on a workflow that loops back', () => {
    expect(happyPath({ transitions: { pending: ['confirmed'], confirmed: ['pending'] } }, 'pickup')).toEqual(['pending', 'confirmed']);
  });

  it('has a default for orders without a workflow', () => {
    expect(happyPath(undefined, 'delivery')).toContain('out_for_delivery');
    expect(happyPath(undefined, 'pickup')).not.toContain('out_for_delivery');
  });
});

describe('moveFocus', () => {
  const setup = (direction = 'ltr') => {
    document.body.innerHTML = `<div style="direction:${direction}"><button>a</button><button>b</button><button>c</button></div>`;
    const items = [...document.querySelectorAll('button')];
    items.forEach((item) => { item.style.direction = direction; });
    const press = (key, orientation) => {
      const event = { key, preventDefault: vi.fn() };
      return { target: moveFocus(event, items, orientation)?.textContent ?? null, prevented: event.preventDefault.mock.calls.length === 1 };
    };
    return { items, press };
  };

  it('wraps around and supports Home and End', () => {
    const { items, press } = setup();
    items[2].focus();
    expect(press('ArrowDown')).toEqual({ target: 'a', prevented: true });
    expect(press('ArrowUp').target).toBe('c');
    expect(press('Home').target).toBe('a');
    expect(press('End').target).toBe('c');
    expect(document.activeElement).toBe(items[2]);
  });

  it('enters from the nearest end when nothing is focused', () => {
    const { press } = setup();
    expect(press('ArrowUp').target).toBe('c');
    document.activeElement.blur();
    expect(press('ArrowDown').target).toBe('a');
  });

  it('leaves other keys and the other axis alone', () => {
    const { press } = setup();
    expect(press('Enter')).toEqual({ target: null, prevented: false });
    expect(press('ArrowDown', 'horizontal').target).toBeNull();
    expect(moveFocus({ key: 'Home', preventDefault() {} }, [])).toBeNull();
  });

  it('follows the reading direction', () => {
    const { items, press } = setup('rtl');
    items[0].focus();
    expect(press('ArrowLeft', 'horizontal').target).toBe('b');
    expect(press('ArrowRight', 'horizontal').target).toBe('a');
  });
});

describe('business colours', () => {
  it('computes WCAG luminance and contrast', () => {
    expect(luminance('#000')).toBe(0);
    expect(luminance('#ffffff')).toBeCloseTo(1);
    expect(contrast('#fff', '#000000')).toBeCloseTo(21);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
    expect(luminance('purple')).toBeNull();
    expect(luminance(undefined)).toBeNull();
  });

  it.each(['#5b4cf0', '#000000', '#b91c1c', '#ffd400', '#f0a23b', '#ffffff', '#3cb371', '#808080'])('keeps button text readable on %s', (colour) => {
    expect(contrast(colour, readableOn(colour))).toBeGreaterThanOrEqual(4.5);
  });

  it('only sets variables for a configured brand', () => {
    expect(brandVars(undefined)).toBeUndefined();
    expect(brandVars({ accentColor: '#fff' })).toBeUndefined();
    expect(brandVars({ primaryColor: '#ffd400' })).toEqual({ '--brand': '#ffd400', '--brand-contrast': '#15151f' });
    expect(brandVars({ primaryColor: '#5b4cf0', accentColor: '#f0a23b' })).toEqual({ '--brand': '#5b4cf0', '--brand-contrast': '#ffffff', '--accent': '#f0a23b' });
    expect(readableOn('not-a-colour')).toBe('#ffffff');
  });
});
