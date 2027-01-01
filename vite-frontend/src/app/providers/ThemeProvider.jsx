import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useMediaQuery } from '../../hooks';
import { brandVars } from '../../utils/brand';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'veylora.theme';

/** Light / dark / system appearance. Applies data-theme to <html>. */
export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || 'system';
    } catch {
      return 'system';
    }
  });
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');
  const resolved = mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#0c0c12' : '#f7f7fb');
  }, [resolved]);

  const setMode = useCallback((next) => {
    setModeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage failures; the choice still applies for this session.
    }
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

/**
 * Applies a business's appearance (colours, corners, density) to the whole page while the
 * calling component is mounted. It is set on <html> so derived shades and portalled
 * dialogs, menus and drawers follow the business too.
 */
export function useBusinessTheme(appearance) {
  const key = JSON.stringify(appearance ? [appearance.primaryColor, appearance.accentColor, appearance.radius, appearance.density] : null);
  useEffect(() => {
    const [primaryColor, accentColor, radius, density] = JSON.parse(key) || [];
    const root = document.documentElement;
    const vars = brandVars({ primaryColor, accentColor }) || {};
    Object.entries(vars).forEach(([name, value]) => root.style.setProperty(name, value));
    if (radius) root.dataset.radius = radius;
    if (density) root.dataset.density = density;
    return () => {
      Object.keys(vars).forEach((name) => root.style.removeProperty(name));
      delete root.dataset.radius;
      delete root.dataset.density;
    };
  }, [key]);
}
