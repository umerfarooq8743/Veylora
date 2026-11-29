import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import { formatMoney, formatDate, formatDateTime, directionFor } from '../../utils/format';

const WorkspaceContext = createContext(null);

/**
 * Business workspace context: the server-resolved role, permissions, modules, settings,
 * labels and branches for the current member, plus the selected branch filter.
 */
export function WorkspaceProvider({ businessId, children }) {
  const [state, setState] = useState({ loading: true, error: null, context: null });
  const [branchId, setBranchIdState] = useState(() => {
    try {
      return localStorage.getItem(`veylora.branch.${businessId}`) || '';
    } catch {
      return '';
    }
  });

  const load = useCallback(async () => {
    try {
      const context = await api.get(`/businesses/${businessId}`);
      setState({ loading: false, error: null, context });
    } catch (error) {
      setState({ loading: false, error, context: null });
    }
  }, [businessId]);

  useEffect(() => {
    setState({ loading: true, error: null, context: null });
    load();
  }, [load]);

  const setBranchId = useCallback(
    (value) => {
      setBranchIdState(value);
      try {
        localStorage.setItem(`veylora.branch.${businessId}`, value);
      } catch {
        // ignore
      }
    },
    [businessId]
  );

  const value = useMemo(() => {
    const context = state.context;
    const permissions = new Set(context?.permissions || []);
    const business = context?.business;
    const locale = business?.locale || 'en-PK';
    const validBranch = context?.branches?.some((branch) => branch._id === branchId) ? branchId : '';
    return {
      ...state,
      businessId,
      business,
      settings: context?.settings,
      branches: context?.branches || [],
      role: context?.role,
      typeConfig: context?.typeConfig,
      labels: context?.typeConfig?.labels || { product: 'Product', products: 'Products', category: 'Category' },
      workflow: context?.typeConfig?.workflow,
      branchId: validBranch,
      setBranchId,
      reload: load,
      base: `/app/${businessId}`,
      can: (permission) => permissions.has(permission),
      canAny: (...list) => list.some((permission) => permissions.has(permission)),
      hasModule: (module) => Boolean(context?.modules?.includes(module)),
      direction: directionFor(locale, context?.settings?.localization?.direction),
      money: (amount, options) => formatMoney(amount, business?.currency, locale, options),
      date: (value, options) => formatDate(value, locale, options, business?.timezone),
      dateTime: (value) => formatDateTime(value, locale, business?.timezone)
    };
  }, [state, businessId, branchId, setBranchId, load]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return context;
}
