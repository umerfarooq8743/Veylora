import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { AuthProvider } from './providers/AuthProvider';
import { ThemeProvider } from './providers/ThemeProvider';
import { FeedbackProvider } from './providers/FeedbackProvider';
import { CartProvider } from './providers/CartProvider';
import { RealtimeProvider } from './providers/RealtimeProvider';
import { FavoritesProvider } from './providers/FavoritesProvider';
import { RequireAuth, RequireGuest, RequirePlatformAdmin, RequirePermission } from './guards';
import { StoreLayout } from '../layouts/StoreLayout';
import { WorkspaceLayout, PlatformLayout } from '../layouts/WorkspaceLayout';
import { ErrorBoundary } from '../components/feedback/ErrorBoundary';
import { PageLoader, EmptyState } from '../components/ui/Display';
import { Button } from '../components/ui/Button';
import { Compass } from 'lucide-react';

// Route-level code splitting: each area is its own chunk, loaded on demand.
const imports = {
  auth: () => import('../modules/auth/AuthPages'),
  store: () => import('../modules/storefront/StorefrontPages'),
  checkout: () => import('../modules/storefront/CheckoutPages'),
  myOrders: () => import('../modules/storefront/MyOrderPages'),
  account: () => import('../modules/account/AccountPage'),
  onboarding: () => import('../modules/onboarding/OnboardingPages'),
  dashboard: () => import('../modules/dashboard/DashboardPage'),
  orders: () => import('../modules/orders/OrderPages'),
  live: () => import('../modules/orders/LiveBoard'),
  catalog: () => import('../modules/products/ProductPages'),
  inventory: () => import('../modules/inventory/InventoryPage'),
  customers: () => import('../modules/customers/CustomerPages'),
  sales: () => import('../modules/sales/SalesPages'),
  team: () => import('../modules/team/TeamPages'),
  settings: () => import('../modules/settings/SettingsPage'),
  insights: () => import('../modules/insights/InsightPages'),
  platform: () => import('../modules/platform/PlatformPages')
};

// Lazy components are created once and cached so route elements keep a stable type.
const lazyCache = new Map();
function L(loader, name) {
  const id = `${Object.keys(imports).find((key) => imports[key] === loader)}:${name}`;
  if (!lazyCache.has(id)) lazyCache.set(id, lazy(() => loader().then((module) => ({ default: module[name] }))));
  const Component = lazyCache.get(id);
  return <PageBoundary><Component /></PageBoundary>;
}

/** Contains a crash to the page so the header and navigation keep working. */
function PageBoundary({ children }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}

/** New pages start at the top; back and forward keep the browser's scroll position. */
function ScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    if (type !== 'POP') window.scrollTo(0, 0);
  }, [pathname, type]);
  return null;
}

const page = (loader, name, guard) => {
  const element = L(loader, name);
  return guard ? <RequirePermission {...guard}>{element}</RequirePermission> : element;
};

function NotFound() {
  return <EmptyState icon={Compass} title="Page not found" description="The page you are looking for does not exist or has moved." action={<Button variant="primary" to="/">Go home</Button>} />;
}

export function AppRoutes() {
  const i = imports;
  return (
    <Suspense fallback={<div className="content"><PageLoader /></div>}>
      <Routes>
        {/* Authentication */}
        <Route path="/login" element={<RequireGuest>{L(i.auth, 'LoginPage')}</RequireGuest>} />
        <Route path="/register" element={<RequireGuest>{L(i.auth, 'RegisterPage')}</RequireGuest>} />
        <Route path="/forgot-password" element={L(i.auth, 'ForgotPasswordPage')} />
        <Route path="/reset-password" element={L(i.auth, 'ResetPasswordPage')} />
        <Route path="/verify-email" element={L(i.auth, 'VerifyEmailPage')} />
        <Route path="/invitations/accept" element={L(i.auth, 'AcceptInvitePage')} />

        {/* Customer storefront */}
        <Route element={<StoreLayout />}>
          <Route index element={L(i.store, 'DiscoverPage')} />
          <Route path="/businesses" element={L(i.store, 'BusinessesPage')} />
          <Route path="/store/:slug" element={L(i.store, 'BusinessStorePage')} />
          <Route path="/cart" element={L(i.checkout, 'CartPage')} />
          <Route path="/checkout" element={<RequireAuth>{L(i.checkout, 'CheckoutPage')}</RequireAuth>} />
          <Route path="/orders" element={<RequireAuth>{L(i.myOrders, 'MyOrdersPage')}</RequireAuth>} />
          <Route path="/orders/:orderId" element={<RequireAuth>{L(i.myOrders, 'MyOrderDetailPage')}</RequireAuth>} />
          <Route path="/account" element={<RequireAuth>{L(i.account, 'AccountPage')}</RequireAuth>} />
          <Route path="/saved" element={<RequireAuth>{L(i.store, 'SavedPage')}</RequireAuth>} />
          <Route path="/start" element={<RequireAuth>{L(i.onboarding, 'CreateBusinessPage')}</RequireAuth>} />
          <Route path="/app" element={<RequireAuth>{L(i.onboarding, 'WorkspacePicker')}</RequireAuth>} />
          <Route path="*" element={<NotFound />} />
        </Route>

        {/* Business workspace */}
        <Route path="/app/:businessId" element={<RequireAuth><WorkspaceLayout /></RequireAuth>}>
          <Route index element={page(i.dashboard, 'DashboardPage', { anyOf: ['analytics.read'], module: 'analytics' })} />
          <Route path="orders" element={page(i.orders, 'OrdersPage', { anyOf: ['orders.read'], module: 'orders' })} />
          <Route path="live" element={page(i.live, 'LiveBoardPage', { anyOf: ['orders.read'], module: 'orders' })} />
          <Route path="deliveries" element={page(i.orders, 'DeliveriesPage', { anyOf: ['delivery.read'], module: 'orders' })} />
          <Route path="orders/:orderId" element={page(i.orders, 'OrderDetailPage', { anyOf: ['orders.read', 'delivery.read'], module: 'orders' })} />
          <Route path="orders/:orderId/invoice" element={page(i.orders, 'InvoicePage', { anyOf: ['orders.read'], module: 'orders' })} />
          <Route path="products" element={page(i.catalog, 'ProductsPage', { anyOf: ['products.read'], module: 'catalog' })} />
          <Route path="products/new" element={page(i.catalog, 'ProductFormPage', { anyOf: ['products.create'], module: 'catalog' })} />
          <Route path="products/:productId" element={page(i.catalog, 'ProductFormPage', { anyOf: ['products.read'], module: 'catalog' })} />
          <Route path="categories" element={page(i.catalog, 'CategoriesPage', { anyOf: ['categories.manage'], module: 'catalog' })} />
          <Route path="inventory" element={page(i.inventory, 'InventoryPage', { anyOf: ['inventory.read'], module: 'inventory' })} />
          <Route path="customers" element={page(i.customers, 'CustomersPage', { anyOf: ['customers.read'], module: 'customers' })} />
          <Route path="customers/:customerId" element={page(i.customers, 'CustomerDetailPage', { anyOf: ['customers.read'], module: 'customers' })} />
          <Route path="payments" element={page(i.sales, 'PaymentsPage', { anyOf: ['payments.read'], module: 'payments' })} />
          <Route path="coupons" element={page(i.sales, 'CouponsPage', { anyOf: ['promotions.manage'], module: 'promotions' })} />
          <Route path="promotions" element={page(i.sales, 'PromotionsPage', { anyOf: ['promotions.manage'], module: 'promotions' })} />
          <Route path="reviews" element={page(i.sales, 'ReviewsPage', { anyOf: ['reviews.read'], module: 'reviews' })} />
          <Route path="reports" element={page(i.insights, 'ReportsPage', { anyOf: ['reports.read'] })} />
          <Route path="audit" element={page(i.insights, 'AuditLogPage', { anyOf: ['audit.read'], module: 'audit' })} />
          <Route path="team" element={page(i.team, 'TeamPage', { anyOf: ['team.read', 'team.manage'], module: 'team' })} />
          <Route path="roles" element={page(i.team, 'RolesPage', { anyOf: ['roles.manage'] })} />
          <Route path="branches" element={page(i.team, 'BranchesPage', { anyOf: ['branches.manage', 'business.read'] })} />
          <Route path="settings" element={page(i.settings, 'SettingsPage', { anyOf: ['settings.read', 'settings.update', 'business.update'] })} />
          <Route path="settings/:section" element={page(i.settings, 'SettingsPage', { anyOf: ['settings.read', 'settings.update', 'business.update'] })} />
          <Route path="*" element={<NotFound />} />
        </Route>

        {/* Platform console */}
        <Route path="/platform" element={<RequireAuth><RequirePlatformAdmin><PlatformLayout /></RequirePlatformAdmin></RequireAuth>}>
          <Route index element={L(i.platform, 'PlatformDashboard')} />
          <Route path="businesses" element={L(i.platform, 'PlatformBusinesses')} />
          <Route path="users" element={L(i.platform, 'PlatformUsers')} />
          <Route path="audit" element={L(i.platform, 'PlatformAudit')} />
        </Route>

        {/* HomeChef legacy routes */}
        <Route path="/home" element={<Navigate to="/" replace />} />
        <Route path="/profile" element={<Navigate to="/account" replace />} />
        <Route path="/chef" element={<Navigate to="/app" replace />} />
        <Route path="/admin" element={<Navigate to="/platform" replace />} />
        <Route path="/admin-dishes" element={<Navigate to="/platform/businesses" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <FeedbackProvider>
          <AuthProvider>
            <RealtimeProvider>
              <FavoritesProvider>
                <CartProvider>
                  <ScrollToTop />
                  <ErrorBoundary>
                    <AppRoutes />
                  </ErrorBoundary>
                </CartProvider>
              </FavoritesProvider>
            </RealtimeProvider>
          </AuthProvider>
        </FeedbackProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
