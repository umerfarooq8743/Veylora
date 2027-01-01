import { createContext, useCallback, useContext, useMemo } from 'react';
import { useLocalStorage } from '../../hooks';
import { addLine, EMPTY_CART, setLineQuantity, toRequestItems } from '../../utils/cart';

const CartContext = createContext(null);

/**
 * Persistent cart (survives refreshes, shared between tabs). The rules live in utils/cart.
 * Only ids and quantities are trusted at checkout; `priceHint` is for display before the
 * server quote arrives.
 */
export function CartProvider({ children }) {
  const [cart, setCart] = useLocalStorage('veylora.cart.v1', EMPTY_CART);

  const add = useCallback((business, item) => setCart((current) => addLine(current, business, item)), [setCart]);
  const setQuantity = useCallback((key, quantity) => setCart((current) => setLineQuantity(current, key, quantity)), [setCart]);
  const remove = useCallback((key) => setCart((current) => setLineQuantity(current, key, 0)), [setCart]);
  const clear = useCallback(() => setCart(EMPTY_CART), [setCart]);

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
      toRequest: () => toRequestItems(items)
    };
  }, [cart, add, setQuantity, remove, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext);
