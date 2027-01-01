import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { ArrowRight, Compass, Home, ShoppingBag, ShoppingCart, UserRound } from 'lucide-react';
import { useAuth } from '../app/providers/AuthProvider';
import { useCart } from '../app/providers/CartProvider';
import { BrandMark, NotificationCenter, UserMenu, ThemeMenuItems } from '../components/navigation/Navigation';
import { Button } from '../components/ui/Button';
import { Menu } from '../components/ui/Display';
import { Sun } from 'lucide-react';
import { loginPath } from '../utils/navigation';

/** Customer-facing shell: storefront header, footer and mobile tab bar. */
export function StoreLayout() {
  const { isAuthenticated, status } = useAuth();
  const cart = useCart();
  const location = useLocation();
  const accountLink = (path) => (isAuthenticated ? path : loginPath({ pathname: path }));
  const browsing = location.pathname === '/' || location.pathname === '/saved' || location.pathname.startsWith('/store/');

  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="store-header">
        <div className="store-header__inner">
          <BrandMark />
          <nav className="store-header__nav" aria-label="Main">
            <NavLink to="/" end>Discover</NavLink>
            <NavLink to="/businesses">Businesses</NavLink>
            {isAuthenticated && <NavLink to="/orders">Orders</NavLink>}
            {isAuthenticated && <NavLink to="/saved">Saved</NavLink>}
          </nav>
          <div className="store-header__actions">
            <Link to="/cart" className="btn btn--ghost btn--icon icon-btn-badge" aria-label={`Cart, ${cart.count} item${cart.count === 1 ? '' : 's'}`}>
              <ShoppingCart />
              {cart.count > 0 && <span className="dot dot--brand">{cart.count > 9 ? '9+' : cart.count}</span>}
            </Link>
            {isAuthenticated ? (
              <>
                <NotificationCenter />
                <UserMenu />
              </>
            ) : status !== 'loading' ? (
              <>
                <Menu label="Appearance" trigger={({ toggle, props }) => <Button variant="ghost" iconOnly icon={Sun} onClick={toggle} aria-label="Appearance" {...props} />}>
                  <ThemeMenuItems />
                </Menu>
                <Button variant="ghost" to={loginPath(location)} className="desktop-only">Sign in</Button>
                <Button variant="primary" to="/register">Get started</Button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main id="main" className="store-main page-enter" key={location.pathname}>
        <Outlet />
      </main>

      <footer className="store-footer">
        <div className="store-footer__inner">
          <span>© {new Date().getFullYear()} Veylora. One platform. Multiple businesses.</span>
          <span className="row">
            <Link to="/start">Sell on Veylora</Link>
            <Link to="/businesses">Browse businesses</Link>
          </span>
        </div>
      </footer>

      {browsing && cart.count > 0 && (
        <Link to="/cart" className="cart-bar">
          <span className="cart-bar__count">{cart.count}</span>
          <span className="truncate">View cart · {cart.business.name}</span>
          <ArrowRight aria-hidden="true" />
        </Link>
      )}

      <nav className="tabbar" aria-label="Primary">
        <NavLink to="/" end><Home /><span>Home</span></NavLink>
        <NavLink to="/businesses"><Compass /><span>Explore</span></NavLink>
        <NavLink to="/cart"><ShoppingCart /><span>Cart</span>{cart.count > 0 && <span className="count">{cart.count}</span>}</NavLink>
        <NavLink to={accountLink('/orders')}><ShoppingBag /><span>Orders</span></NavLink>
        <NavLink to={accountLink('/account')}><UserRound /><span>Account</span></NavLink>
      </nav>
    </>
  );
}
