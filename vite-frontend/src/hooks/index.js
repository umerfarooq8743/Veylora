import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Data fetching hook with request cancellation and stale-response protection.
 * `loader(signal)` must return a promise. Re-runs when `deps` change; with
 * `keepPrevious: false` the old data is dropped then (use it when deps identify a record).
 */
export function useQuery(loader, deps = [], { enabled = true, keepPrevious = true } = {}) {
  const [state, setState] = useState({ data: undefined, error: null, loading: enabled });
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const requestId = useRef(0);

  const run = useCallback(async (signal, keep) => {
    const id = ++requestId.current;
    setState((previous) => ({ data: keep ? previous.data : undefined, error: null, loading: true }));
    try {
      const data = await loaderRef.current(signal);
      if (id === requestId.current && !signal?.aborted) setState({ data, error: null, loading: false });
    } catch (error) {
      if (signal?.aborted || error?.name === 'CanceledError') return;
      if (id === requestId.current) setState((previous) => ({ data: previous.data, error, loading: false }));
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setState((previous) => ({ ...previous, loading: false }));
      return undefined;
    }
    const controller = new AbortController();
    run(controller.signal, keepPrevious);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, run, ...deps]);

  // Reloading refreshes what is on screen, so the current data always stays visible.
  const reload = useCallback(() => run(new AbortController().signal, true), [run]);
  const setData = useCallback((updater) => setState((previous) => ({ ...previous, data: typeof updater === 'function' ? updater(previous.data) : updater })), []);
  return { ...state, reload, setData };
}

/** Wraps an async action with pending/error state. */
export function useAction(action) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const actionRef = useRef(action);
  actionRef.current = action;
  const run = useCallback(async (...args) => {
    setPending(true);
    setError(null);
    try {
      return await actionRef.current(...args);
    } catch (err) {
      setError(err);
      throw err;
    } finally {
      setPending(false);
    }
  }, []);
  return { run, pending, error, setError };
}

/** Returns [ref, width]: the element's current width in pixels, or `fallback` until it is measured. */
export function useElementWidth(fallback = 0) {
  const ref = useRef(/** @type {any} */ (null));
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return /** @type {const} */ ([ref, width]);
}

export function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * Text box state for a search that is applied after a pause in typing. `applied` is the
 * value currently in effect (usually from the URL); when it changes for another reason
 * (back button, "Clear filters") the box follows.
 */
export function useSearchField(applied, apply, delay = 300) {
  const [text, setText] = useState(applied);
  const debounced = useDebounced(text, delay);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const lastApplied = useRef(applied);
  useEffect(() => {
    if (debounced === lastApplied.current) return;
    lastApplied.current = debounced;
    applyRef.current(debounced);
  }, [debounced]);
  useEffect(() => {
    if (applied === lastApplied.current) return;
    lastApplied.current = applied;
    setText(applied);
  }, [applied]);
  return [text, setText];
}

const APP_NAME = 'Veylora';

/** Sets the browser tab title while the page is shown. */
export function usePageTitle(title) {
  useEffect(() => {
    if (!title) return undefined;
    document.title = `${title} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [title]);
}

/** State kept in localStorage and shared with other open tabs. */
export function useLocalStorage(key, initialValue) {
  const [value, setValue] = useState(() => {
    try {
      const stored = window.localStorage.getItem(key);
      return stored === null ? initialValue : JSON.parse(stored);
    } catch {
      return initialValue;
    }
  });
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== key || event.newValue === null) return;
      try {
        setValue(JSON.parse(event.newValue));
      } catch {
        // Written by something else; keep the current value.
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage may be full or disabled (private mode); state still works in memory.
    }
  }, [key, value]);
  return [value, setValue];
}

export function useMediaQuery(query) {
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false);
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const media = window.matchMedia(query);
    const listener = () => setMatches(media.matches);
    listener();
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [query]);
  return matches;
}

/** Registers keyboard shortcuts like "mod+k" (mod = Cmd on macOS, Ctrl elsewhere). */
export function useHotkey(combo, handler, { enabled = true } = {}) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    if (!enabled) return undefined;
    const parts = combo.toLowerCase().split('+');
    const key = parts.pop();
    const listener = (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (parts.includes('mod') && !mod) return;
      if (parts.includes('shift') !== event.shiftKey) return;
      if (event.key.toLowerCase() !== key) return;
      const target = event.target;
      if (!parts.includes('mod') && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      event.preventDefault();
      handlerRef.current(event);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [combo, enabled]);
}

export function useClickOutside(ref, handler, active = true) {
  useEffect(() => {
    if (!active) return undefined;
    const listener = (event) => {
      if (ref.current && !ref.current.contains(event.target)) handler(event);
    };
    document.addEventListener('pointerdown', listener);
    return () => document.removeEventListener('pointerdown', listener);
  }, [ref, handler, active]);
}

/** List-page state (page, search, sort, filters) synced to the URL query string. */
export function useListParams(searchParams, setSearchParams, defaults = {}) {
  const params = useMemo(() => {
    const result = { page: 1, limit: 20, q: '', sort: '', ...defaults };
    for (const [key, value] of searchParams.entries()) result[key] = ['page', 'limit'].includes(key) ? Number(value) || result[key] : value;
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const update = useCallback(
    (patch) => {
      const next = { ...params, ...patch };
      if (!('page' in patch)) next.page = 1;
      const query = {};
      for (const [key, value] of Object.entries(next)) {
        if (value !== '' && value !== undefined && value !== null && value !== defaults[key] && !(key === 'page' && value === 1) && !(key === 'limit' && value === 20)) query[key] = String(value);
      }
      setSearchParams(query, { replace: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params, setSearchParams]
  );
  return [params, update];
}

/** Calls `fn` every `ms` while the tab is visible. */
export function useInterval(fn, ms, enabled = true) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!enabled) return undefined;
    const tick = () => document.visibilityState === 'visible' && fnRef.current();
    const timer = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ms, enabled]);
}
