import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { formatMoney, initials, directionFor, rangePreset, cx, assetUrl, sentenceCase } from '../utils/format';
import { CartProvider, useCart } from '../app/providers/CartProvider';
import { DataTable } from '../components/tables/DataTable';
import { Field, Input, useForm } from '../components/ui/Field';
import { isNavItemVisible, WORKSPACE_NAV } from '../constants/navigation';
import { orderStatusMeta } from '../constants/status';
import { ApiError } from '../api/client';

describe('format utilities', () => {
  it('formats money per currency and locale', () => {
    expect(formatMoney(1300, 'PKR', 'en-PK')).toMatch(/1,300/);
    expect(formatMoney(19.5, 'USD', 'en-US')).toBe('$19.50');
    expect(formatMoney(0, 'USD', 'en-US')).toBe('$0');
  });

  it('falls back safely on an invalid currency', () => {
    expect(formatMoney(5, 'NOT', 'en')).toMatch(/5/);
  });

  it('derives initials, title case and class names', () => {
    expect(initials('Ayesha Khan Malik')).toBe('AK');
    expect(initials('')).toBe('?');
    expect(sentenceCase('out_for_delivery')).toBe('Out for delivery');
    expect(sentenceCase(undefined)).toBe('');
    expect(cx('a', false, null, 'b')).toBe('a b');
  });

  it('detects right-to-left locales and honours overrides', () => {
    expect(directionFor('ur-PK')).toBe('rtl');
    expect(directionFor('ar')).toBe('rtl');
    expect(directionFor('en-PK')).toBe('ltr');
    expect(directionFor('ur-PK', 'ltr')).toBe('ltr');
    expect(directionFor('en', 'rtl')).toBe('rtl');
  });

  it('computes date presets', () => {
    const { from, to } = rangePreset('7d');
    expect(Math.round((to - from) / 86400000)).toBeGreaterThanOrEqual(6);
    const yesterday = rangePreset('yesterday');
    expect(yesterday.to < rangePreset('today').from).toBe(true);
  });

  it('keeps absolute asset URLs untouched', () => {
    expect(assetUrl('https://img.example/a.png')).toBe('https://img.example/a.png');
    expect(assetUrl('/uploads/x.png')).toBe('/uploads/x.png');
    expect(assetUrl('')).toBe('');
  });
});

describe('ApiError', () => {
  it('maps validation details to field errors', () => {
    const error = new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: 'Invalid', details: [{ path: 'email', message: 'Bad email' }, { path: 'price', message: 'Required' }] });
    expect(error.fieldErrors).toEqual({ email: 'Bad email', price: 'Required' });
    expect(new ApiError().code).toBe('NETWORK_ERROR');
  });
});

describe('CartProvider', () => {
  const wrapper = ({ children }) => <CartProvider>{children}</CartProvider>;
  const kitchen = { _id: 'b1', name: 'Kitchen', slug: 'kitchen' };

  it('merges identical lines, separates different options and persists', () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.add(kitchen, { productId: 'p1', name: 'Biryani', options: ['o2', 'o1'], quantity: 1, priceHint: 650 }));
    act(() => result.current.add(kitchen, { productId: 'p1', name: 'Biryani', options: ['o1', 'o2'], quantity: 2, priceHint: 650 }));
    act(() => result.current.add(kitchen, { productId: 'p1', name: 'Biryani', options: [], quantity: 1, priceHint: 650 }));
    expect(result.current.items).toHaveLength(2);
    expect(result.current.count).toBe(4);
    expect(JSON.parse(localStorage.getItem('veylora.cart.v1')).items).toHaveLength(2);
    expect(result.current.toRequest()[0]).toEqual({ productId: 'p1', variantId: null, options: ['o2', 'o1'], quantity: 3 });
  });

  it('starts a new cart when switching business and removes lines at zero', () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.add(kitchen, { productId: 'p1', name: 'A' }));
    act(() => result.current.add({ _id: 'b2', name: 'Grocer' }, { productId: 'p9', name: 'Milk' }));
    expect(result.current.business._id).toBe('b2');
    expect(result.current.items.map((line) => line.productId)).toEqual(['p9']);
    act(() => result.current.setQuantity(result.current.items[0].key, 0));
    expect(result.current.items).toHaveLength(0);
    expect(result.current.business).toBeNull();
  });

  it('caps quantities at 999', () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.add(kitchen, { productId: 'p1', name: 'A', quantity: 998 }));
    act(() => result.current.add(kitchen, { productId: 'p1', name: 'A', quantity: 5 }));
    expect(result.current.items[0].quantity).toBe(999);
  });
});

describe('DataTable', () => {
  const columns = [
    { key: 'name', header: 'Name', sortable: true, mobile: 'title' },
    { key: 'price', header: 'Price', align: 'right' }
  ];
  const rows = [{ _id: '1', name: 'Biryani', price: 650 }, { _id: '2', name: 'Nihari', price: 850 }];

  it('renders rows, sorts and selects', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    const onSelect = vi.fn();
    render(<DataTable id="t" columns={columns} rows={rows} sort="" onSort={onSort} selectable selected={[]} onSelect={onSelect} />);
    const table = screen.getByRole('table');
    expect(within(table).getByText('Biryani')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: /Name/ }));
    expect(onSort).toHaveBeenCalledWith('name');
    await user.click(within(table).getByLabelText('Select all rows on this page'));
    expect(onSelect).toHaveBeenCalledWith(['1', '2']);
  });

  it('cycles sort direction and shows bulk actions for a selection', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    render(<DataTable id="t2" columns={columns} rows={rows} sort="name" onSort={onSort} selectable selected={['1']} onSelect={() => {}} bulkActions={<button type="button">Archive</button>} />);
    await user.click(within(screen.getByRole('table')).getByRole('button', { name: /Name/ }));
    expect(onSort).toHaveBeenCalledWith('-name');
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();
  });

  it('shows the empty state and the error state with retry', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<DataTable id="t3" columns={columns} rows={[]} empty={<p>Nothing yet</p>} />);
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
    const onRetry = vi.fn();
    rerender(<DataTable id="t3" columns={columns} rows={[]} error={{ message: 'Server down' }} onRetry={onRetry} />);
    expect(screen.getByText('Server down')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('renders an access-denied state for 403 errors', () => {
    render(<MemoryRouter><DataTable id="t4" columns={columns} rows={[]} error={{ status: 403, message: 'Nope' }} /></MemoryRouter>);
    expect(screen.getByText("You don't have access to this")).toBeInTheDocument();
  });

  it('renders mobile cards alongside the table', () => {
    render(<DataTable id="t5" columns={columns} rows={rows} />);
    expect(screen.getAllByText('Biryani')).toHaveLength(2);
  });
});

describe('Field', () => {
  it('links label, hint and error to the control accessibly', () => {
    function Harness() {
      const form = useForm({ email: '' });
      return <Field label="Email" hint="We never share it" error="Enter a valid email" required><Input {...form.bind('email')} /></Field>;
    }
    render(<Harness />);
    const input = screen.getByRole('textbox', { name: 'Email' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toBeRequired();
    expect(input).toHaveAccessibleDescription('Enter a valid email');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email');
  });

  it('useForm applies server field errors and clears them on change', async () => {
    const user = userEvent.setup();
    let api;
    function Harness() {
      api = useForm({ name: '' });
      return <Field label="Name" error={api.errors.name}><Input {...api.bind('name')} /></Field>;
    }
    render(<Harness />);
    act(() => {
      api.applyServerErrors(new ApiError({ status: 422, details: [{ path: 'name', message: 'Required' }] }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Required');
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'A');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('permission-aware navigation', () => {
  const visible = (permissions, modules) =>
    WORKSPACE_NAV.flatMap((section) => section.items).filter((item) => isNavItemVisible(item, { can: (p) => permissions.includes(p), hasModule: (m) => modules.includes(m) })).map((item) => item.key);

  it('shows delivery staff only their deliveries', () => {
    expect(visible(['business.read', 'delivery.read', 'delivery.update'], ['orders', 'catalog'])).toEqual(['deliveries', 'branches', 'storefront']);
  });

  it('hides items for disabled modules even with permission', () => {
    const keys = visible(['inventory.read', 'orders.read', 'analytics.read'], ['orders']);
    expect(keys).toContain('orders');
    expect(keys).not.toContain('inventory');
    expect(keys).not.toContain('dashboard');
  });

  it('uses workflow labels for order statuses with a fallback', () => {
    const workflow = { statuses: [{ key: 'in_progress', label: 'Working on it', tone: 'accent' }] };
    expect(orderStatusMeta('in_progress', workflow).label).toBe('Working on it');
    expect(orderStatusMeta('cancelled').label).toBe('Cancelled');
    expect(orderStatusMeta('mystery').label).toBe('mystery');
  });
});
