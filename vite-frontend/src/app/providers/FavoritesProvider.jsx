import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from './AuthProvider';
import { useToast } from './FeedbackProvider';
import { cx } from '../../utils/format';
import { loginPath } from '../../utils/navigation';

const FavoritesContext = createContext(null);

/** Saved products for the signed-in customer, with optimistic toggling. */
export function FavoritesProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [ids, setIds] = useState(() => new Set());
  const toast = useToast();

  useEffect(() => {
    if (!isAuthenticated) {
      setIds(new Set());
      return;
    }
    api.get('/me/favorites').then((data) => setIds(new Set(data.ids.map(String)))).catch(() => {});
  }, [isAuthenticated]);

  const toggle = useCallback(
    async (productId) => {
      const key = String(productId);
      const saved = ids.has(key);
      setIds((current) => {
        const next = new Set(current);
        if (saved) next.delete(key);
        else next.add(key);
        return next;
      });
      try {
        if (saved) await api.delete(`/me/favorites/${key}`);
        else await api.put(`/me/favorites/${key}`);
      } catch (error) {
        setIds((current) => {
          const next = new Set(current);
          if (saved) next.add(key);
          else next.delete(key);
          return next;
        });
        toast.fromError(error, 'Could not update saved items');
      }
    },
    [ids, toast]
  );

  const value = useMemo(() => ({ ids, isSaved: (id) => ids.has(String(id)), toggle, count: ids.size }), [ids, toggle]);
  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export const useFavorites = () => useContext(FavoritesContext);

/** Heart button; prompts sign-in for guests. */
export function FavoriteButton({ productId, className, size = 'sm' }) {
  const { isAuthenticated } = useAuth();
  const favorites = useFavorites();
  const navigate = useNavigate();
  const location = useLocation();
  const saved = favorites?.isSaved(productId);
  return (
    <button
      type="button"
      className={cx('btn btn--icon fav-btn', size === 'sm' && 'btn--sm', saved && 'is-saved', className)}
      aria-pressed={Boolean(saved)}
      aria-label={saved ? 'Remove from saved' : 'Save for later'}
      title={saved ? 'Remove from saved' : 'Save for later'}
      onClick={(event) => {
        event.stopPropagation();
        if (!isAuthenticated) navigate(loginPath(location));
        else favorites.toggle(productId);
      }}
    >
      <Heart aria-hidden="true" />
    </button>
  );
}
