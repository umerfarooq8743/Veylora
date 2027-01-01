import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell, Building2, Check, ChevronsUpDown, LogOut, Monitor, Moon, Plus, ShieldCheck, Store, Sun, UserRound, CheckCheck, ShoppingBag, Heart
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../app/providers/AuthProvider';
import { useTheme } from '../../app/providers/ThemeProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useInterval } from '../../hooks';
import { useRealtime } from '../../app/providers/RealtimeProvider';
import { formatRelative, sentenceCase } from '../../utils/format';
import { LogoMark } from './Logo';
import { Avatar, Badge, EmptyState, Menu, MenuItem } from '../ui/Display';
import { Button } from '../ui/Button';
import { Drawer } from '../ui/Dialog';

export function BrandMark({ to = '/' }) {
  return (
    <Link to={to} className="brand" aria-label="Veylora home">
      <span className="brand__mark" aria-hidden="true"><LogoMark size={32} /></span>
      <span className="sidebar__label">Veylora</span>
    </Link>
  );
}

export function ThemeMenuItems() {
  const { mode, setMode } = useTheme();
  return (
    <>
      <div className="menu__label">Appearance</div>
      <MenuItem icon={Sun} checked={mode === 'light'} onClick={() => setMode('light')}>Light</MenuItem>
      <MenuItem icon={Moon} checked={mode === 'dark'} onClick={() => setMode('dark')}>Dark</MenuItem>
      <MenuItem icon={Monitor} checked={mode === 'system'} onClick={() => setMode('system')}>System</MenuItem>
    </>
  );
}

export function UserMenu() {
  const { user, memberships, isPlatformAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  if (!user) return null;
  const signOut = async () => {
    const ended = await logout();
    navigate('/login');
    if (!ended) toast.error('Signed out on this screen only', 'The server could not be reached. Sign in and out again to end the session everywhere.');
  };
  return (
    <Menu
      label="Account menu"
      trigger={({ toggle, props }) => (
        <button type="button" className="btn btn--ghost btn--icon" onClick={toggle} aria-label="Open account menu" {...props}>
          <Avatar name={user.name} src={user.avatarUrl} size="sm" />
        </button>
      )}
    >
      <div style={{ padding: '8px 12px' }}>
        <strong style={{ display: 'block' }} className="truncate">{user.name}</strong>
        <span className="subtle truncate" style={{ fontSize: 'var(--text-xs)', display: 'block' }}>{user.email}</span>
      </div>
      <div className="menu__sep" />
      <MenuItem icon={UserRound} to="/account">Account & security</MenuItem>
      <MenuItem icon={ShoppingBag} to="/orders">My orders</MenuItem>
      <MenuItem icon={Heart} to="/saved">Saved</MenuItem>
      {memberships.length > 0 && <MenuItem icon={Building2} to="/app">Business workspace</MenuItem>}
      {isPlatformAdmin && <MenuItem icon={ShieldCheck} to="/platform">Platform admin</MenuItem>}
      <MenuItem icon={Store} to="/">Storefront</MenuItem>
      <div className="menu__sep" />
      <ThemeMenuItems />
      <div className="menu__sep" />
      <MenuItem icon={LogOut} danger onClick={signOut}>Sign out</MenuItem>
    </Menu>
  );
}

/** Switches between the businesses the user is an active member of. */
export function BusinessSwitcher({ current }) {
  const { memberships } = useAuth();
  const navigate = useNavigate();
  return (
    <Menu
      align="left"
      label="Switch business"
      trigger={({ toggle, props }) => (
        <button type="button" className="switcher" onClick={toggle} {...props}>
          <Avatar name={current?.name} src={current?.logoUrl} size="sm" square />
          <span className="switcher__text">
            <strong>{current?.name || 'Select business'}</strong>
            <small>{current?.role ? sentenceCase(current.role) : 'Workspace'}</small>
          </span>
          <ChevronsUpDown aria-hidden="true" />
        </button>
      )}
    >
      <div className="menu__label">Your businesses</div>
      {memberships.map((membership) => (
        <MenuItem key={membership.business._id} icon={membership.business._id === current?._id ? Check : Building2} onClick={() => navigate(`/app/${membership.business._id}`)}>
          {membership.business.name}
        </MenuItem>
      ))}
      <div className="menu__sep" />
      <MenuItem icon={Plus} to="/start">Create a business</MenuItem>
    </Menu>
  );
}

export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0, loading: true });
  const toast = useToast();
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      const result = await api.list('/me/notifications', { limit: 30 });
      setData({ items: result.items, unread: result.meta.unreadCount || 0, loading: false });
    } catch {
      setData((current) => ({ ...current, loading: false }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useInterval(load, 120_000);
  useRealtime((event, payload) => {
    if (event !== 'notification') return;
    setData((current) => ({ ...current, items: [payload, ...current.items.filter((item) => item._id !== payload._id)].slice(0, 30), unread: current.unread + 1 }));
    toast.info(payload.title, payload.body);
  });

  const markAll = async () => {
    try {
      await api.post('/me/notifications/read', {});
      load();
    } catch (error) {
      toast.fromError(error, 'Could not update notifications');
    }
  };

  const openItem = async (item) => {
    if (!item.readAt) api.post('/me/notifications/read', { ids: [item._id] }).then(load).catch(() => {});
    if (item.link) {
      setOpen(false);
      navigate(item.link);
    }
  };

  return (
    <>
      <button type="button" className="btn btn--ghost btn--icon icon-btn-badge" onClick={() => setOpen(true)} aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ''}`}>
        <Bell />
        {data.unread > 0 && <span className="dot">{data.unread > 9 ? '9+' : data.unread}</span>}
      </button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Notifications"
        footer={data.unread > 0 ? <Button icon={CheckCheck} onClick={markAll}>Mark all as read</Button> : null}
      >
        {data.items.length === 0 ? (
          <EmptyState icon={Bell} title="You're all caught up" description="Order updates, stock alerts and team activity will appear here." />
        ) : (
          <ul className="list-plain stack stack--sm">
            {data.items.map((item) => (
              <li key={item._id}>
                <button
                  type="button"
                  className="card card--interactive"
                  style={{ width: '100%', textAlign: 'left', padding: 'var(--space-3) var(--space-4)', borderColor: item.readAt ? undefined : 'var(--brand-soft)', background: item.readAt ? undefined : 'var(--brand-softer)' }}
                  onClick={() => openItem(item)}
                >
                  <div className="row row--between row--nowrap">
                    <strong style={{ fontSize: 'var(--text-sm)' }}>{item.title}</strong>
                    {!item.readAt && <Badge tone="accent">New</Badge>}
                  </div>
                  {item.body && <p className="muted" style={{ fontSize: 'var(--text-sm)', marginTop: 2 }}>{item.body}</p>}
                  <small className="subtle">{formatRelative(item.createdAt)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Drawer>
    </>
  );
}
