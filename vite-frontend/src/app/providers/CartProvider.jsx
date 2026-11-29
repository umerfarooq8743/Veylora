import { createContext, useCallback, useContext, useMemo } from 'react';
import { useLocalStorage } from '../../hooks';

const CartContext = createContext(null);
const EMPTY = { business: null, items: [] };

const lineKey = (item) => [item.productId, item.variantId || '', [...(item.options || [])].sort().join('.')].join(':');

/**
 * Persistent cart (survives refreshes). Holds one business at a time because each order
 * belongs to one business. Only ids and quantities are trusted at checkout; `priceHint`
 * is for display before the server quote arrives.
 */
export function CartProvider({ children }) {
  const [cart, setCart] = useLocalStorage('veylora.cart.v1', EMPTY);

  const add = useCallback(
    (business, item) => {
      setCart((current) => {
        const sameBusiness = current.business && current.business._id === business._id;
        const base = sameBusiness ? current : { business, items: [] };
        const key = lineKey(item);
        const existing = base.items.find((line) => line.key === key);
        const items = existing
          ? base.items.map((line) => (line.key === key ? { ...line, quantity: Math.min(999, line.quantity + (item.quantity || 1)) } : line))
          : [...base.items, { ...item, key, quantity: item.quantity || 1 }];
        return { business: base.business, items };
      });
    },
    [setCart]
  );

  const setQuantity = useCallback(
    (key, quantity) =>
      setCart((current) => ({
        ...current,
        items: quantity <= 0 ? current.items.filter((line) => line.key !== key) : current.items.map((line) => (line.key === key ? { ...line, quantity: Math.min(999, quantity) } : line))
      })),
    [setCart]
  );

  const remove = useCallback((key) => setCart((current) => ({ ...current, items: current.items.filter((line) => line.key !== key) })), [setCart]);
  const clear = useCallback(() => setCart(EMPTY), [setCart]);

  const value = useMemo(() => {
    const items = cart.items || [];
    return {
      business: items.length ? cart.business : null,
      items,
      count: items.reduce((sum, line) => sum + line.quantity, 0),
      add,
      setQuantity,
      remove,
      clear,
      /** Payload for /me/cart/quote and /me/checkout. */
      toRequest: () => items.map((line) => ({ productId: line.productId, variantId: line.variantId || null, options: line.options || [], quantity: line.quantity }))
    };
  }, [cart, add, setQuantity, remove, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext);
