import {
  BarChart3, Boxes, ClipboardList, CreditCard, FileClock, LayoutDashboard, MapPin, MessageSquareText,
  Package, Radio, Settings, ShieldCheck, Store, Tags, TicketPercent, Truck, Users, UserRoundCog, FolderTree, Megaphone
} from 'lucide-react';

/**
 * Workspace navigation. Each item declares the module and any-of permissions that make it
 * visible. This only hides UI; the API enforces the same rules server-side.
 */
export const WORKSPACE_NAV = [
  {
    heading: 'Overview',
    items: [{ key: 'dashboard', label: 'Dashboard', path: '', icon: LayoutDashboard, module: 'analytics', anyOf: ['analytics.read'] }]
  },
  {
    heading: 'Operations',
    items: [
      { key: 'live', label: 'Live board', path: 'live', icon: Radio, module: 'orders', anyOf: ['orders.read'] },
      { key: 'orders', label: 'Orders', path: 'orders', icon: ClipboardList, module: 'orders', anyOf: ['orders.read'] },
      { key: 'deliveries', label: 'My deliveries', path: 'deliveries', icon: Truck, module: 'orders', anyOf: ['delivery.read'], hideIf: ['orders.read'] },
      { key: 'products', label: 'Products', labelKey: 'products', path: 'products', icon: Package, module: 'catalog', anyOf: ['products.read'] },
      { key: 'categories', label: 'Categories', path: 'categories', icon: FolderTree, module: 'catalog', anyOf: ['categories.manage'] },
      { key: 'inventory', label: 'Inventory', path: 'inventory', icon: Boxes, module: 'inventory', anyOf: ['inventory.read'] }
    ]
  },
  {
    heading: 'Customers & sales',
    items: [
      { key: 'customers', label: 'Customers', path: 'customers', icon: Users, module: 'customers', anyOf: ['customers.read'] },
      { key: 'payments', label: 'Payments', path: 'payments', icon: CreditCard, module: 'payments', anyOf: ['payments.read'] },
      { key: 'coupons', label: 'Coupons', path: 'coupons', icon: TicketPercent, module: 'promotions', anyOf: ['promotions.manage'] },
      { key: 'promotions', label: 'Promotions', path: 'promotions', icon: Megaphone, module: 'promotions', anyOf: ['promotions.manage'] },
      { key: 'reviews', label: 'Reviews', path: 'reviews', icon: MessageSquareText, module: 'reviews', anyOf: ['reviews.read'] }
    ]
  },
  {
    heading: 'Insights',
    items: [
      { key: 'reports', label: 'Reports', path: 'reports', icon: BarChart3, anyOf: ['reports.read'] },
      { key: 'audit', label: 'Audit log', path: 'audit', icon: FileClock, module: 'audit', anyOf: ['audit.read'] }
    ]
  },
  {
    heading: 'Business',
    items: [
      { key: 'team', label: 'Team', path: 'team', icon: UserRoundCog, module: 'team', anyOf: ['team.read', 'team.manage'] },
      { key: 'roles', label: 'Roles', path: 'roles', icon: ShieldCheck, anyOf: ['roles.manage'] },
      { key: 'branches', label: 'Branches', path: 'branches', icon: MapPin, anyOf: ['branches.manage', 'business.read'] },
      { key: 'settings', label: 'Settings', path: 'settings', icon: Settings, anyOf: ['settings.read', 'settings.update', 'business.update'] },
      { key: 'storefront', label: 'View storefront', path: '__storefront', icon: Store, anyOf: ['business.read'] }
    ]
  }
];

export const PLATFORM_NAV = [
  {
    heading: 'Platform',
    items: [
      { key: 'overview', label: 'Overview', path: '/platform', icon: LayoutDashboard },
      { key: 'businesses', label: 'Businesses', path: '/platform/businesses', icon: Store },
      { key: 'users', label: 'Users', path: '/platform/users', icon: Users },
      { key: 'audit', label: 'Audit log', path: '/platform/audit', icon: FileClock }
    ]
  }
];

export const TAG_ICON = Tags;

export function isNavItemVisible(item, { can, hasModule }) {
  if (item.module && !hasModule(item.module)) return false;
  if (item.hideIf?.some((permission) => can(permission))) return false;
  return !item.anyOf || item.anyOf.some((permission) => can(permission));
}
