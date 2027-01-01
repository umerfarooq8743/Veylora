import { Link } from 'react-router-dom';
import { Check, ChevronRight, Clock, ImagePlus, MapPin, Package, Rocket, Store, UserPlus, X } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useLocalStorage, useQuery } from '../../hooks';
import { PRODUCT_STATUS } from '../../constants/enums';

/**
 * Onboarding checklist for new businesses. Every item is computed from real data
 * (no manual ticking), and the card disappears once everything is done or dismissed.
 */
export function GettingStarted({ hasOrders }) {
  const ws = useWorkspace();
  const [dismissed, setDismissed] = useLocalStorage(`veylora.onboarding.${ws.businessId}.dismissed`, false);
  const products = useQuery((signal) => api.list(`/businesses/${ws.businessId}/products`, { limit: 1, status: PRODUCT_STATUS.PUBLISHED }, { signal }), [ws.businessId], { enabled: ws.can('products.read') && !dismissed });
  const team = useQuery((signal) => api.list(`/businesses/${ws.businessId}/team/members`, { limit: 2 }, { signal }), [ws.businessId], { enabled: ws.canAny('team.read', 'team.manage') && !dismissed });

  if (dismissed || !ws.canAny('business.update', 'products.create')) return null;

  const hasZones = ws.branches.some((branch) => branch.deliveryZones?.some((zone) => zone.active));
  const pickupOnly = ws.settings?.checkout && !ws.settings.checkout.allowDelivery;
  const items = [
    { key: 'product', label: `Publish your first ${ws.labels.product.toLowerCase()}`, hint: 'Customers can only order published items.', icon: Package, done: (products.data?.meta?.total || 0) > 0, to: `${ws.base}/products/new`, show: ws.can('products.create') },
    { key: 'brand', label: 'Add your logo', hint: 'Shown on your storefront, invoices and receipts.', icon: ImagePlus, done: Boolean(ws.business.logoUrl), to: `${ws.base}/settings/business`, show: ws.can('business.update') },
    { key: 'hours', label: 'Set your opening hours', hint: 'Customers see when you are open today.', icon: Clock, done: Boolean(ws.business.updatedAt && ws.settings?.general?.businessHours?.some((day) => day.open !== '09:00' || day.close !== '22:00' || day.closed)), to: `${ws.base}/settings/general`, show: ws.can('settings.update') },
    { key: 'delivery', label: 'Set up delivery areas', hint: 'Delivery zones set fees and minimum orders per area.', icon: MapPin, done: hasZones || pickupOnly, to: `${ws.base}/branches`, show: ws.can('branches.manage') },
    { key: 'team', label: 'Invite your team', hint: 'Add chefs, managers and delivery staff with the right access.', icon: UserPlus, done: (team.data?.meta?.total || 0) > 1, to: `${ws.base}/team`, show: ws.can('team.manage') },
    { key: 'order', label: 'Receive your first order', hint: 'Share your storefront link with customers.', icon: Store, done: hasOrders, to: `/store/${ws.business.slug}`, show: true }
  ].filter((item) => item.show);

  const completed = items.filter((item) => item.done).length;
  if (products.loading || team.loading || completed === items.length) return null;
  const percent = Math.round((completed / items.length) * 100);

  return (
    <section className="card onboarding" aria-labelledby="onboarding-title">
      <header className="onboarding__header">
        <span className="onboarding__icon" aria-hidden="true"><Rocket /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="onboarding-title" className="card__title">Get {ws.business.name} ready for customers</h2>
          <p className="card__subtitle">{completed} of {items.length} done</p>
          <div className="progress" style={{ marginTop: 10, maxWidth: 360 }} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Setup progress"><span style={{ width: `${percent}%` }} /></div>
        </div>
        <button type="button" className="btn btn--ghost btn--icon btn--sm" onClick={() => setDismissed(true)} aria-label="Dismiss setup checklist"><X /></button>
      </header>
      <ul className="onboarding__list list-plain">
        {items.map((item) => (
          <li key={item.key}>
            <Link to={item.to} className={`onboarding__item ${item.done ? 'is-done' : ''}`}>
              <span className="onboarding__check" aria-hidden="true">{item.done ? <Check /> : <item.icon />}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong>{item.label}</strong>
                <small>{item.done ? 'Done' : item.hint}</small>
              </span>
              {!item.done && <ChevronRight aria-hidden="true" className="subtle" />}
              <span className="sr-only">{item.done ? '(completed)' : '(to do)'}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
