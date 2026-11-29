import { render, screen } from '@testing-library/react';
import { nextStatus, minutesSince, formatElapsed } from '../modules/orders/LiveBoard';
import { OpenBadge } from '../modules/storefront/StorefrontPages';

const workflow = {
  transitions: {
    pending: ['confirmed', 'preparing', 'cancelled'],
    ready: ['out_for_delivery', 'completed'],
    completed: []
  },
  deliveryOnly: ['out_for_delivery']
};

describe('live board helpers', () => {
  it('advances to the first forward status, skipping cancel', () => {
    expect(nextStatus(workflow, { status: 'pending', fulfillment: { type: 'delivery' } })).toBe('confirmed');
  });

  it('skips delivery-only steps for pickup orders', () => {
    expect(nextStatus(workflow, { status: 'ready', fulfillment: { type: 'pickup' } })).toBe('completed');
    expect(nextStatus(workflow, { status: 'ready', fulfillment: { type: 'delivery' } })).toBe('out_for_delivery');
  });

  it('returns null for terminal or unknown statuses', () => {
    expect(nextStatus(workflow, { status: 'completed', fulfillment: {} })).toBeNull();
    expect(nextStatus(undefined, { status: 'pending' })).toBeNull();
  });

  it('formats elapsed time for kitchen screens', () => {
    expect(formatElapsed(0)).toBe('0 min');
    expect(formatElapsed(59)).toBe('59 min');
    expect(formatElapsed(65)).toBe('1h 05m');
    expect(formatElapsed(1412)).toBe('23h 32m');
    expect(formatElapsed(2067)).toBe('1d 10h');
  });

  it('counts whole minutes since a timestamp and never goes negative', () => {
    const now = Date.parse('2026-06-03T10:30:00Z');
    expect(minutesSince('2026-06-03T10:00:30Z', now)).toBe(29);
    expect(minutesSince('2026-06-03T11:00:00Z', now)).toBe(0);
  });
});

describe('OpenBadge', () => {
  it('shows open with the closing time', () => {
    render(<OpenBadge status={{ open: true, closesAt: '22:00' }} />);
    expect(screen.getByText('Open now · until 22:00')).toBeInTheDocument();
  });

  it('shows when a closed business opens next', () => {
    render(<OpenBadge status={{ open: false, opensAt: '09:00', opensDay: 'tomorrow' }} />);
    expect(screen.getByText('Closed · opens tomorrow 09:00')).toBeInTheDocument();
  });

  it('renders nothing when the business is always open', () => {
    const { container } = render(<OpenBadge status={{ open: true, alwaysOpen: true }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
