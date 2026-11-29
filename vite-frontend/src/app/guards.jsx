import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './providers/AuthProvider';
import { useWorkspace } from './providers/WorkspaceProvider';
import { AccessDenied, PageLoader } from '../components/ui/Display';

/** UX-only route protection. The API independently enforces every rule. */
export function RequireAuth({ children }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <div className="content"><PageLoader /></div>;
  if (status !== 'authenticated') return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return children;
}

export function RequireGuest({ children }) {
  const { status } = useAuth();
  const location = useLocation();
  // Only bounce users who arrive already signed in. When a user signs in/registers on
  // this page, the page itself decides where to go next (e.g. onboarding).
  const [statusOnArrival, setStatusOnArrival] = useState(status === 'loading' ? null : status);
  useEffect(() => {
    if (statusOnArrival === null && status !== 'loading') setStatusOnArrival(status);
  }, [status, statusOnArrival]);
  if (status === 'loading' || statusOnArrival === null) return null;
  if (statusOnArrival === 'authenticated') {
    const next = new URLSearchParams(location.search).get('next');
    return <Navigate to={next && next.startsWith('/') && !next.startsWith('//') ? next : '/'} replace />;
  }
  return children;
}

export function RequirePlatformAdmin({ children }) {
  const { isPlatformAdmin } = useAuth();
  if (!isPlatformAdmin) return <div className="content"><AccessDenied message="This area is limited to platform administrators." /></div>;
  return children;
}

/** Renders children only when the member holds one of the permissions (and module, if given). */
export function RequirePermission({ anyOf = [], module, children }) {
  const { canAny, hasModule } = useWorkspace();
  if (module && !hasModule(module)) return <AccessDenied message="This module is turned off for this business. An owner can enable it in Settings → Business." />;
  if (anyOf.length && !canAny(...anyOf)) return <AccessDenied />;
  return children;
}
