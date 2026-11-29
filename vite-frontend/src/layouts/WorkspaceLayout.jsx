import { useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ClipboardList, LayoutDashboard, Menu as MenuIcon, MoreHorizontal, Package, PanelLeftClose, PanelLeftOpen, Search, Truck, Plus } from 'lucide-react';
import { WorkspaceProvider, useWorkspace } from '../app/providers/WorkspaceProvider';
import { brandStyle } from '../app/providers/ThemeProvider';
import { WORKSPACE_NAV, PLATFORM_NAV, isNavItemVisible } from '../constants/navigation';
import { BrandMark, BusinessSwitcher, NotificationCenter, UserMenu } from '../components/navigation/Navigation';
import { CommandPalette } from '../components/navigation/CommandPalette';
import { Drawer } from '../components/ui/Dialog';
import { Button } from '../components/ui/Button';
import { Alert, Avatar, ErrorState, PageLoader } from '../components/ui/Display';
import { useAuth } from '../app/providers/AuthProvider';
import { Select } from '../components/ui/Field';
import { useHotkey, useLocalStorage } from '../hooks';

function SidebarNav({ sections, onNavigate }) {
  return (
    <nav className="sidebar__nav" aria-label="Workspace">
      {sections.map((section) => (
        <div key={section.heading} className="sidebar__section">
          <div className="sidebar__heading">{section.heading}</div>
          {section.items.map((item) => (
            <NavLink key={item.key} to={item.to} end={item.end} className="sidebar__link" onClick={onNavigate} title={item.label} target={item.external ? '_blank' : undefined}>
              <item.icon aria-hidden="true" />
              <span className="sidebar__label">{item.label}</span>
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Generic application shell used by the business workspace and the platform console. */
export function AppShell({ sections, switcher, topbarExtra, searchEndpoint, searchActions, recentKey, tabs, children, style, dir }) {
  const [collapsed, setCollapsed] = useLocalStorage('veylora.sidebar.collapsed', false);
  const { user } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const location = useLocation();
  useHotkey('mod+k', () => setPalette(true));
  useHotkey('/', () => setPalette(true));

  return (
    <div className="shell" data-collapsed={collapsed} style={style} dir={dir}>
      <a href="#main" className="skip-link">Skip to content</a>
      <aside className="sidebar" aria-label="Sidebar">
        <div className="sidebar__top">{collapsed ? <BrandMark to="/app" /> : switcher || <BrandMark />}</div>
        <SidebarNav sections={sections} />
        <div className="sidebar__footer">
          <div className="sidebar__user">
            <Avatar name={user?.name} src={user?.avatarUrl} size="sm" />
            <span className="sidebar__user-text sidebar__label">
              <strong className="truncate">{user?.name}</strong>
              <small className="truncate">{user?.email}</small>
            </span>
            <button type="button" className="btn btn--ghost btn--icon btn--sm sidebar__collapse" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <Button variant="ghost" iconOnly icon={MenuIcon} className="mobile-only" onClick={() => setDrawer(true)} aria-label="Open navigation" />
          <button type="button" className="topbar__search" onClick={() => setPalette(true)} aria-label="Search (Ctrl K)">
            <Search aria-hidden="true" />
            <span className="truncate">Search…</span>
            <span className="kbd desktop-only">Ctrl K</span>
          </button>
          {topbarExtra}
          <div className="topbar__actions">
            <NotificationCenter />
            <UserMenu />
          </div>
        </header>
        <main id="main" className="content page-enter" key={location.pathname} tabIndex={-1}>
          {children}
        </main>
      </div>

      {tabs && (
        <nav className="tabbar" aria-label="Quick navigation">
          {tabs.map((tab) =>
            tab.onClick ? (
              <button key={tab.label} type="button" onClick={() => (tab.key === 'more' ? setDrawer(true) : tab.onClick())}>
                <tab.icon /><span>{tab.label}</span>
              </button>
            ) : (
              <NavLink key={tab.label} to={tab.to} end={tab.end}><tab.icon /><span>{tab.label}</span></NavLink>
            )
          )}
        </nav>
      )}

      <Drawer open={drawer} onClose={() => setDrawer(false)} side="left" title={switcher ? '' : 'Menu'} label="Navigation">
        {switcher && <div style={{ marginBottom: 'var(--space-3)' }}>{switcher}</div>}
        <SidebarNav sections={sections} onNavigate={() => setDrawer(false)} />
      </Drawer>

      <CommandPalette open={palette} onClose={() => setPalette(false)} endpoint={searchEndpoint} actions={searchActions} recentKey={recentKey} />
    </div>
  );
}

function WorkspaceShell() {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const { business, loading, error, can, hasModule, base, branches, branchId, setBranchId, labels, role } = workspace;

  const sections = useMemo(
    () =>
      WORKSPACE_NAV.map((section) => ({
        heading: section.heading,
        items: section.items
          .filter((item) => isNavItemVisible(item, { can, hasModule }))
          .map((item) => ({
            ...item,
            label: item.labelKey === 'products' ? labels.products : item.label,
            to: item.path === '__storefront' ? `/store/${business?.slug}` : `${base}${item.path ? `/${item.path}` : ''}`,
            end: item.path === ''
          }))
      })).filter((section) => section.items.length),
    [can, hasModule, base, business?.slug, labels]
  );

  if (loading) return <div className="content"><PageLoader /></div>;
  if (error) {
    return (
      <div className="content">
        <ErrorState error={error} title={error.status === 404 ? 'Business not found' : 'Could not open this business'} onRetry={() => navigate('/app')} />
      </div>
    );
  }

  const searchActions = sections.flatMap((section) => section.items.map((item) => ({ label: item.label, to: item.to, icon: item.icon })));
  if (can('products.create')) searchActions.unshift({ label: `New ${labels.product.toLowerCase()}`, to: `${base}/products/new`, icon: Plus });

  const tabs = [
    can('analytics.read') && hasModule('analytics') ? { label: 'Home', to: base, end: true, icon: LayoutDashboard } : null,
    can('orders.read') ? { label: 'Orders', to: `${base}/orders`, icon: ClipboardList } : can('delivery.read') ? { label: 'Deliveries', to: `${base}/deliveries`, icon: Truck } : null,
    can('products.read') ? { label: labels.products, to: `${base}/products`, icon: Package } : null,
    { label: 'More', key: 'more', icon: MoreHorizontal, onClick: () => {} }
  ].filter(Boolean);

  const appearance = workspace.settings?.appearance;
  return (
    <AppShell
      sections={sections}
      switcher={<BusinessSwitcher current={{ ...business, role }} />}
      searchEndpoint={`/businesses/${business._id}/search`}
      searchActions={searchActions}
      recentKey={business._id}
      tabs={tabs}
      style={brandStyle(appearance)}
      dir={workspace.direction}
      topbarExtra={
        branches.length > 1 ? (
          <div className="desktop-only" style={{ width: 200 }}>
            <Select value={branchId} onChange={(event) => setBranchId(event.target.value)} aria-label="Branch filter">
              <option value="">{workspace.branches.length === 1 ? branches[0].name : 'All branches'}</option>
              {branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.name}</option>)}
            </Select>
          </div>
        ) : null
      }
    >
      <div data-radius={appearance?.radius} data-density={appearance?.density} style={{ display: 'contents' }}>
        {business.status !== 'active' && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <Alert tone={business.status === 'suspended' ? 'danger' : 'warning'} title={business.status === 'suspended' ? 'This business is suspended' : 'Awaiting platform approval'}>
              {business.status === 'suspended'
                ? business.statusReason || 'Contact the platform administrator to restore access.'
                : 'Your business is pending approval. You can set it up, but it is hidden from customers until approved.'}
            </Alert>
          </div>
        )}
        <Outlet />
      </div>
    </AppShell>
  );
}

export function WorkspaceLayout() {
  const { businessId } = useParams();
  return (
    <WorkspaceProvider businessId={businessId} key={businessId}>
      <WorkspaceShell />
    </WorkspaceProvider>
  );
}

export function PlatformLayout() {
  const sections = PLATFORM_NAV.map((section) => ({ ...section, items: section.items.map((item) => ({ ...item, to: item.path, end: item.path === '/platform' })) }));
  return (
    <AppShell
      sections={sections}
      searchEndpoint="/platform/search"
      searchActions={sections[0].items.map((item) => ({ label: item.label, to: item.to, icon: item.icon }))}
      recentKey="platform"
    >
      <Outlet />
    </AppShell>
  );
}
