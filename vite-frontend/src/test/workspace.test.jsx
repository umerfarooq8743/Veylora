import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { api } from '../api/client';
import { FileInput } from '../components/ui/Field';
import { AreaChart, ColumnChart } from '../components/charts/Charts';
import { InventoryPage } from '../modules/inventory/InventoryPage';
import { OrderDetailPage } from '../modules/orders/OrderPages';
import { contrast } from '../utils/brand';
import { colorFor } from '../utils/format';

vi.mock('../app/providers/WorkspaceProvider', () => ({
  useWorkspace: () => ({ businessId: 'b1', base: '/app/b1', branches: [{ _id: 'br1', name: 'Main' }], branchId: '', labels: { products: 'Products' }, settings: {}, can: (permission) => permission !== 'delivery.manage', hasModule: () => true, date: String, dateTime: String, money: (value) => `Rs ${value}`, workflow: { statuses: [{ key: 'pending', label: 'Pending' }, { key: 'confirmed', label: 'Confirmed' }], transitions: {} } })
}));
vi.mock('../app/providers/FeedbackProvider', () => ({ useToast: () => ({ success: vi.fn(), fromError: vi.fn() }), useConfirm: () => async () => true }));

describe('adjusting stock', () => {
  const level = { _id: 'l1', productId: 'p1', branchId: 'br1', product: { name: 'Milk' }, branch: { name: 'Main' }, onHand: 12, reserved: 2, available: 10, threshold: 5 };

  async function openDialog() {
    vi.spyOn(api, 'list').mockResolvedValue({ items: [level], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } });
    const post = vi.spyOn(api, 'post').mockResolvedValue({});
    const user = userEvent.setup();
    render(<MemoryRouter><InventoryPage /></MemoryRouter>);
    await user.click((await screen.findAllByRole('button', { name: 'Adjust' }, { timeout: 10_000 }))[0]);
    return { user, post, save: screen.getByRole('button', { name: 'Save' }) };
  }

  afterEach(() => vi.restoreAllMocks());

  it('never turns an empty count into zero stock', async () => {
    const { user, post, save } = await openDialog();
    await user.click(screen.getByText('Set exact count'));
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('New on-hand quantity'), '0');
    expect(save).toBeEnabled();
    await user.click(save);
    expect(post).toHaveBeenCalledWith('/businesses/b1/inventory/adjust', expect.objectContaining({ mode: 'set', quantity: 0 }));
  });

  it('can change only the alert threshold', async () => {
    const { user, post, save } = await openDialog();
    await user.type(screen.getByLabelText('Low-stock alert threshold'), '8');
    await user.click(save);
    expect(post).toHaveBeenCalledWith('/businesses/b1/inventory/adjust', expect.objectContaining({ mode: 'delta', quantity: 0, lowStockThreshold: 8 }));
  });
});

describe('cancelling an order', () => {
  const order = {
    _id: 'o1', orderNumber: 'ORD-1', status: 'pending', createdAt: '2027-01-01T10:00:00Z', allowedTransitions: ['confirmed', 'cancelled'],
    customer: { name: 'Ali' }, items: [], statusHistory: [], fulfillment: { type: 'pickup' }, payment: { method: 'cod', status: 'pending' },
    pricing: { subtotal: 100, discountTotal: 0, deliveryFee: 0, taxTotal: 0, total: 100 }
  };
  afterEach(() => vi.restoreAllMocks());

  it('keeps the dialog and the reason when the request fails', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url) => (url.endsWith('/orders/o1') ? order : []));
    const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/orders/o1']}><Routes><Route path="/orders/:orderId" element={<OrderDetailPage />} /></Routes></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }, { timeout: 10_000 }));
    await user.type(screen.getByLabelText('Reason'), 'Out of rice');
    await user.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(screen.getByLabelText('Reason')).toHaveValue('Out of rice');
    await user.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(post).toHaveBeenLastCalledWith('/businesses/b1/orders/o1/status', { status: 'cancelled', reason: 'Out of rice' });
    expect(screen.queryByLabelText('Reason')).not.toBeInTheDocument();
  });
});

describe('FileInput', () => {
  it('is reachable by keyboard and accepts the same file twice', async () => {
    const onFile = vi.fn();
    const user = userEvent.setup();
    render(<label>Upload logo<FileInput onFile={onFile} /></label>);
    await user.tab();
    expect(screen.getByLabelText('Upload logo')).toHaveFocus();
    const file = new File(['x'], 'logo.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Upload logo'), file);
    await user.upload(screen.getByLabelText('Upload logo'), file);
    expect(onFile).toHaveBeenCalledTimes(2);
  });
});

describe('charts', () => {
  const data = Array.from({ length: 30 }, (_, i) => ({ x: `d${i + 1}`, y: i }));
  const labels = (container) => [...container.querySelectorAll('svg text')].map((node) => node.textContent).filter((text) => text.startsWith('d'));
  let resize;
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { constructor(callback) { resize = (width) => callback([{ contentRect: { width } }]); } observe() {} disconnect() {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([['area', AreaChart], ['column', ColumnChart]])('%s chart draws at its real width with fewer labels on phones', (_name, Chart) => {
    const { container } = render(<Chart title="Revenue" data={data} height={200} />);
    const wide = labels(container);
    act(() => resize(300));
    const narrow = labels(container);
    expect(container.querySelector('.chart svg').getAttribute('viewBox')).toBe('0 0 300 200');
    expect(narrow.length).toBeLessThan(wide.length);
    expect(narrow.at(-1)).toBe('d30');
  });

  it.each([3, 7, 10, 11, 25, 99])('count axis up to %i shows evenly spaced whole numbers', (max) => {
    const { container } = render(<ColumnChart title="Orders" data={[{ x: 'd1', y: max }]} />);
    const ticks = [...container.querySelectorAll('svg text.tabular')].map((node) => Number(node.textContent));
    const gaps = new Set(ticks.slice(1).map((tick, i) => tick - ticks[i]));
    expect(ticks.every(Number.isInteger)).toBe(true);
    expect(gaps.size).toBe(1);
    expect(Math.max(...ticks)).toBeGreaterThanOrEqual(max);
  });

  it('draws a single point and no data without invalid coordinates', () => {
    const { container, rerender } = render(<AreaChart title="Revenue" data={[{ x: 'd1', y: 5 }]} />);
    expect(container.innerHTML).not.toContain('NaN');
    rerender(<AreaChart title="Revenue" data={[]} />);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  });
});

describe('name colours', () => {
  const toHex = (h, s, l) => {
    const channel = (n) => {
      const k = (n + h / 30) % 12;
      return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
    };
    return `#${channel(0)}${channel(8)}${channel(4)}`;
  };

  it('keeps white initials readable on every hue', () => {
    const hues = new Set();
    for (let i = 0; i < 1500; i += 1) {
      for (const [, h, s, l] of colorFor(`Business ${i}`).matchAll(/hsl\((\d+) (\d+)% (\d+)%\)/g)) {
        hues.add(h);
        expect(contrast(toHex(Number(h), s / 100, l / 100), '#ffffff')).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(hues.size).toBeGreaterThan(300);
  });
});
