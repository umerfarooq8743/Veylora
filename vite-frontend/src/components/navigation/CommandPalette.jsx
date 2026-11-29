import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { ArrowRight, Clock, Package, Search, ClipboardList, Users, MapPin, UserRoundCog, Building2, UserRound } from 'lucide-react';
import { api } from '../../api/client';
import { useDebounced, useLocalStorage } from '../../hooks';

const TYPE_ICONS = { product: Package, order: ClipboardList, customer: Users, branch: MapPin, employee: UserRoundCog, business: Building2, user: UserRound };

/**
 * Global search + quick actions (Ctrl/Cmd+K). Results come from a permission-aware search
 * endpoint, so members only see records they may access.
 */
export function CommandPalette({ open, onClose, endpoint, actions = [], recentKey }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useLocalStorage(`veylora.recent.${recentKey}`, []);
  const debounced = useDebounced(query, 220);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setResults([]);
    setActive(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 10);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(timer);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !endpoint || debounced.trim().length < 1) {
      setResults([]);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    api
      .get(endpoint, { q: debounced.trim() }, { signal: controller.signal })
      .then((data) => setResults(data || []))
      .catch(() => {})
      .finally(() => !controller.signal.aborted && setLoading(false));
    return () => controller.abort();
  }, [debounced, endpoint, open]);

  const filteredActions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return actions.filter((action) => !q || action.label.toLowerCase().includes(q)).slice(0, 8);
  }, [actions, query]);

  const items = useMemo(() => {
    const list = [];
    if (!query.trim() && recent.length) recent.forEach((item) => list.push({ ...item, group: 'Recent', icon: Clock }));
    results.forEach((item) => list.push({ ...item, group: 'Results', icon: TYPE_ICONS[item.type] || Search }));
    filteredActions.forEach((item) => list.push({ ...item, group: 'Go to', title: item.label, icon: item.icon || ArrowRight }));
    return list;
  }, [query, recent, results, filteredActions]);

  useEffect(() => setActive(0), [items.length]);

  const choose = (item) => {
    if (!item) return;
    if (item.group === 'Results') setRecent([{ type: item.type, id: item.id, title: item.title, subtitle: item.subtitle, link: item.link }, ...recent.filter((entry) => entry.link !== item.link)].slice(0, 6));
    onClose();
    if (item.run) item.run();
    else if (item.link || item.to) navigate(item.link || item.to);
  };

  if (!open) return null;
  let lastGroup = null;
  return createPortal(
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog palette" role="dialog" aria-modal="true" aria-label="Search and quick actions">
        <div className="palette__input">
          <Search aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search orders, products, customers… or jump to a page"
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-item-${active}` : undefined}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose();
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((value) => Math.min(items.length - 1, value + 1));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((value) => Math.max(0, value - 1));
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                choose(items[active]);
              }
            }}
          />
          {loading ? <span className="spinner" aria-label="Searching" /> : <span className="kbd">Esc</span>}
        </div>
        <div className="palette__list" id="palette-list" role="listbox">
          {items.length === 0 && (
            <p className="subtle" style={{ padding: 'var(--space-6)', textAlign: 'center', fontSize: 'var(--text-sm)' }}>
              {query.trim() ? (loading ? 'Searching…' : 'No matches found.') : 'Type to search.'}
            </p>
          )}
          {items.map((item, index) => {
            const header = item.group !== lastGroup ? <div className="palette__group">{item.group}</div> : null;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={`${item.group}-${item.link || item.to || item.label}-${index}`}>
                {header}
                <button
                  id={`palette-item-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === active}
                  className="palette__item"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(item)}
                >
                  <Icon aria-hidden="true" />
                  <span style={{ minWidth: 0 }}>
                    <span className="truncate" style={{ display: 'block' }}>{item.title}</span>
                    {item.subtitle && <small className="truncate">{item.subtitle}</small>}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
}
