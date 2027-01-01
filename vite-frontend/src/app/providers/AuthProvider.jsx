import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, http, refreshSession, setSessionExpiredHandler, tokenStore } from '../../api/client';
import { PLATFORM_ROLE } from '../../constants/enums';

const AuthContext = createContext(null);

/**
 * Session state. On load the app silently exchanges the httpOnly refresh cookie for an
 * in-memory access token, then loads the profile and memberships from the server.
 * Roles and permissions shown in the UI always come from the API, never local storage.
 */
export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null, memberships: [] });

  const loadMe = useCallback(async () => {
    const me = await api.get('/auth/me');
    setState({ status: 'authenticated', user: me.user, memberships: me.memberships });
    return me;
  }, []);

  useEffect(() => {
    let cancelled = false;
    setSessionExpiredHandler(() => setState({ status: 'anonymous', user: null, memberships: [] }));
    refreshSession()
      .then(() => !cancelled && loadMe())
      .catch(() => !cancelled && setState({ status: 'anonymous', user: null, memberships: [] }));
    return () => {
      cancelled = true;
    };
  }, [loadMe]);

  const establish = useCallback(
    async (payload) => {
      tokenStore.set(payload.accessToken);
      return loadMe();
    },
    [loadMe]
  );

  const login = useCallback(async (credentials) => establish(await api.post('/auth/login', credentials)), [establish]);
  const register = useCallback(async (input) => {
    const payload = await api.post('/auth/register', input);
    await establish(payload);
    return payload;
  }, [establish]);

  /** Always signs out here. Resolves to false when the server session could not be ended. */
  const logout = useCallback(async () => {
    const ended = await http.post('/auth/logout').then(() => true, () => false);
    tokenStore.clear();
    setState({ status: 'anonymous', user: null, memberships: [] });
    return ended;
  }, []);

  const updateUser = useCallback((user) => setState((previous) => ({ ...previous, user: { ...previous.user, ...user } })), []);

  const value = useMemo(
    () => ({
      ...state,
      isAuthenticated: state.status === 'authenticated',
      isPlatformAdmin: state.user?.platformRole === PLATFORM_ROLE.SUPER_ADMIN,
      login,
      register,
      logout,
      refresh: loadMe,
      updateUser
    }),
    [state, login, register, logout, loadMe, updateUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
