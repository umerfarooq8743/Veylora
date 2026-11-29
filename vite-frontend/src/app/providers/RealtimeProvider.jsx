import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { API_BASE_URL, refreshSession, tokenStore } from '../../api/client';
import { useAuth } from './AuthProvider';

const RealtimeContext = createContext({ subscribe: () => () => {}, connected: false });

/**
 * Keeps one Server-Sent Events stream open per signed-in tab (fetch-based so the bearer
 * token can be sent as a header). Reconnects with backoff, refreshes an expired token,
 * and fans events out to subscribers (notification center, live order board...).
 */
export function RealtimeProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const listeners = useRef(new Set());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined' || !window.TextDecoderStream) return undefined;
    let stopped = false;
    let controller = null;
    let retryDelay = 1000;
    let retryTimer = null;

    const dispatch = (block) => {
      let event = 'message';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (!data) return;
      try {
        const payload = JSON.parse(data);
        listeners.current.forEach((listener) => listener(event, payload));
      } catch {
        // Ignore malformed frames.
      }
    };

    const connect = async () => {
      controller = new AbortController();
      try {
        const response = await fetch(`${API_BASE_URL}/me/stream`, {
          headers: { Authorization: `Bearer ${tokenStore.get()}`, 'X-Veylora-Client': 'web' },
          credentials: 'include',
          signal: controller.signal
        });
        if (response.status === 401) {
          await refreshSession();
          throw new Error('token refreshed');
        }
        if (!response.ok || !response.body) throw new Error(`stream ${response.status}`);
        setConnected(true);
        retryDelay = 1000;
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let index;
          while ((index = buffer.indexOf('\n\n')) >= 0) {
            dispatch(buffer.slice(0, index));
            buffer = buffer.slice(index + 2);
          }
        }
      } catch (error) {
        if (stopped || error?.name === 'AbortError') return;
      }
      setConnected(false);
      if (!stopped) {
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 30_000);
      }
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      controller?.abort();
      setConnected(false);
    };
  }, [isAuthenticated]);

  const subscribe = useCallback((listener) => {
    listeners.current.add(listener);
    return () => listeners.current.delete(listener);
  }, []);

  return <RealtimeContext.Provider value={{ subscribe, connected }}>{children}</RealtimeContext.Provider>;
}

/** Subscribe to live events: handler(eventName, payload). */
export function useRealtime(handler) {
  const { subscribe } = useContext(RealtimeContext);
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });
  useEffect(() => subscribe((event, payload) => handlerRef.current(event, payload)), [subscribe]);
}

export function useRealtimeStatus() {
  return useContext(RealtimeContext).connected;
}
