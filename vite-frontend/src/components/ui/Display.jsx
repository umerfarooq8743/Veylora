import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowDownRight, ArrowUpRight, ChevronRight, Inbox, Lock, Minus, RefreshCw } from 'lucide-react';
import { cx, initials, assetUrl, formatPercent, colorFor } from '../../utils/format';
import { useClickOutside } from '../../hooks';
import { Button } from './Button';
import { Sparkline } from '../charts/Sparkline';

export function Card({ title, subtitle, actions, children, footer, padded = true, className, ...props }) {
  return (
    <section className={cx('card', className)} {...props}>
      {(title || actions) && (
        <header className="card__header">
          <div>
            {title && <h2 className="card__title">{title}</h2>}
            {subtitle && <p className="card__subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </header>
      )}
      {padded ? <div className="card__body">{children}</div> : children}
      {footer && <footer className="card__footer">{footer}</footer>}
    </section>
  );
}

export function StatCard({ label, value, icon: Icon, change, hint, loading, trend, tone = 'brand' }) {
  const direction = change === null || change === undefined || change === 0 ? 'flat' : change > 0 ? 'up' : 'down';
  const DeltaIcon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  return (
    <div className={`card stat stat--${tone}`}>
      <div className="stat__label">
        {Icon && <span className="stat__icon"><Icon aria-hidden="true" /></span>}
        {label}
      </div>
      <div className="stat__row">
        {loading ? <div className="skeleton" style={{ height: 30, width: '60%' }} /> : <div className="stat__value">{value}</div>}
        {!loading && trend && <Sparkline values={trend} />}
      </div>
      <div className="stat__meta">
        {change !== undefined && (
          <span className={`delta delta--${direction}`} title="Change versus the previous period">
            <DeltaIcon aria-hidden="true" />
            {change === null ? 'New' : formatPercent(change)}
          </span>
        )}
        {hint && <span>{hint}</span>}
      </div>
    </div>
  );
}

export function Badge({ tone, dot, children, className }) {
  return <span className={cx('badge', tone && `badge--${tone}`, dot && 'badge--dot', className)}>{children}</span>;
}

export function Avatar({ name, src, size, square }) {
  return (
    <span className={cx('avatar', size && `avatar--${size}`, square && 'avatar--square')} aria-hidden={!src} style={src ? undefined : { '--avatar-bg': colorFor(name) }}>
      {src ? <img src={assetUrl(src)} alt="" loading="lazy" /> : initials(name)}
    </span>
  );
}

export function Spinner({ label = 'Loading' }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function Skeleton({ height = 16, width = '100%', style, className }) {
  return <div className={cx('skeleton', className)} style={{ height, width, ...style }} aria-hidden="true" />;
}

export function PageLoader() {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      <Skeleton height={32} width="40%" />
      <div className="grid grid--4">
        {[0, 1, 2, 3].map((index) => <Skeleton key={index} height={110} />)}
      </div>
      <Skeleton height={320} />
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, secondary }) {
  return (
    <div className="empty">
      <div className="empty__icon"><Icon aria-hidden="true" /></div>
      <h3 className="empty__title">{title}</h3>
      {description && <p className="empty__text">{description}</p>}
      {(action || secondary) && <div className="empty__actions">{action}{secondary}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = 'Could not load this data' }) {
  if (error?.status === 403) return <AccessDenied message={error.message} />;
  return (
    <div className="empty" role="alert">
      <div className="empty__icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', borderColor: 'transparent' }}><AlertCircle /></div>
      <h3 className="empty__title">{title}</h3>
      <p className="empty__text">{error?.message || 'Please try again.'}</p>
      {onRetry && <Button icon={RefreshCw} onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function AccessDenied({ message }) {
  return (
    <EmptyState
      icon={Lock}
      title="You don't have access to this"
      description={message || 'Your role in this business does not include this area. Ask a business owner or admin if you need access.'}
    />
  );
}

export function Alert({ tone = 'info', icon: Icon = AlertCircle, title, children }) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon aria-hidden="true" />
      <div>
        {title && <strong style={{ display: 'block' }}>{title}</strong>}
        {children}
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions, breadcrumbs }) {
  return (
    <header className="page-header">
      <div style={{ minWidth: 0 }}>
        {breadcrumbs?.length > 0 && (
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            {breadcrumbs.map((crumb, index) => (
              <span key={crumb.label} className="row" style={{ gap: 6 }}>
                {index > 0 && <ChevronRight aria-hidden="true" />}
                {crumb.to ? <Link to={crumb.to}>{crumb.label}</Link> : <span aria-current="page">{crumb.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="page-header__title">{title}</h1>
        {description && <p className="page-header__description">{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  );
}

/** Dropdown menu. `trigger` receives { open, toggle, props }. */
export function Menu({ trigger, children, align = 'right', label }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false), open);
  return (
    <div
      ref={ref}
      style={{ position: 'relative' }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      {trigger({ open, toggle: () => setOpen((value) => !value), props: { 'aria-haspopup': 'menu', 'aria-expanded': open } })}
      {open && (
        <div className={`menu menu--${align}`} role="menu" aria-label={label} style={{ top: 'calc(100% + 6px)' }} onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ icon: Icon, children, onClick, to, danger, checked }) {
  const className = cx('menu__item', danger && 'menu__item--danger');
  const content = (
    <>
      {Icon && <Icon aria-hidden="true" />}
      <span style={{ flex: 1 }}>{children}</span>
      {checked && <span aria-hidden="true">✓</span>}
    </>
  );
  if (to) return <Link role="menuitem" className={className} to={to}>{content}</Link>;
  return (
    <button role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked} type="button" className={className} onClick={onClick}>
      {content}
    </button>
  );
}

export function Tabs({ value, onChange, tabs, label }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab.value} role="tab" type="button" className="tab" aria-selected={value === tab.value} onClick={() => onChange(tab.value)}>
          {tab.icon && <tab.icon size={15} aria-hidden="true" />}
          {tab.label}
          {tab.count !== undefined && <span className="badge">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta || !meta.total) return null;
  const { page, totalPages, total, limit } = meta;
  const from = (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  return (
    <nav className="pagination" aria-label="Pagination">
      <span className="tabular">{from}–{to} of {total}</span>
      <div className="pagination__controls">
        <Button size="sm" onClick={() => onPage(page - 1)} disabled={page <= 1}>Previous</Button>
        <span className="tabular">Page {page} of {totalPages}</span>
        <Button size="sm" onClick={() => onPage(page + 1)} disabled={page >= totalPages}>Next</Button>
      </div>
    </nav>
  );
}
