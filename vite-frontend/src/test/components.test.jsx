import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { useBusinessTheme } from '../app/providers/ThemeProvider';
import { PriceSummary, ProductImage, QuantityStepper } from '../components/commerce/Commerce';
import { ErrorBoundary } from '../components/feedback/ErrorBoundary';
import { Button } from '../components/ui/Button';
import { FormDialog } from '../components/ui/Dialog';
import { Menu, MenuItem, PageHeader, Pagination, Tabs } from '../components/ui/Display';
import { ChoiceCard, Field, Input, RatingInput } from '../components/ui/Field';
import { useQuery, useSearchField } from '../hooks';

const deferred = () => {
  let settle;
  const promise = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  return { promise, ...settle };
};

describe('FormDialog', () => {
  const setup = (onSubmit, props) => {
    const onClose = vi.fn();
    render(<FormDialog open title="New coupon" onClose={onClose} onSubmit={onSubmit} {...props}><Field label="Code"><Input /></Field></FormDialog>);
    return { onClose, user: userEvent.setup() };
  };

  it('submits with Enter and cannot be submitted twice', async () => {
    const request = deferred();
    const onSubmit = vi.fn(() => request.promise);
    const { user } = setup(onSubmit);
    await user.type(screen.getByLabelText('Code'), 'SAVE10{Enter}{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await act(async () => request.resolve());
    expect(save).toBeEnabled();
  });

  it('does not submit while disabled and closes with Cancel', async () => {
    const onSubmit = vi.fn();
    const { user, onClose } = setup(onSubmit, { disabled: true });
    await user.type(screen.getByLabelText('Code'), '{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('does not submit a form around it', async () => {
    const outer = vi.fn((event) => event.preventDefault());
    const inner = vi.fn();
    render(<form onSubmit={outer}><FormDialog open title="Inner" onClose={() => {}} onSubmit={inner}><Input aria-label="Name" /></FormDialog></form>);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }));
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });
});

describe('useQuery', () => {
  it('keeps data on reload but drops it when the record changes', async () => {
    const requests = [];
    const loader = vi.fn(() => { const request = deferred(); requests.push(request); return request.promise; });
    const { result, rerender } = renderHook(({ id }) => useQuery(loader, [id], { keepPrevious: false }), { initialProps: { id: 1 } });
    await act(async () => requests[0].resolve('first'));
    act(() => { result.current.reload(); });
    expect(result.current).toMatchObject({ data: 'first', loading: true });
    await act(async () => requests[1].resolve('fresh'));
    expect(result.current).toMatchObject({ data: 'fresh', loading: false });
    rerender({ id: 2 });
    expect(result.current.data).toBeUndefined();
  });

  it('ignores an old answer that arrives late', async () => {
    const requests = {};
    const { result, rerender } = renderHook(({ id }) => useQuery(() => (requests[id] = deferred()).promise, [id]), { initialProps: { id: 'a' } });
    rerender({ id: 'b' });
    await act(async () => requests.b.resolve('B'));
    await act(async () => requests.a.resolve('A'));
    expect(result.current.data).toBe('B');
  });

  it('reports an error and recovers on reload', async () => {
    const loader = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('ok');
    const { result } = renderHook(() => useQuery(loader, []));
    await act(async () => {});
    expect(result.current.error.message).toBe('offline');
    await act(async () => { await result.current.reload(); });
    expect(result.current).toMatchObject({ data: 'ok', error: null, loading: false });
  });
});

describe('useSearchField', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const setup = (initial = '') => {
    const apply = vi.fn();
    const view = renderHook(({ applied }) => useSearchField(applied, apply, 300), { initialProps: { applied: initial } });
    return { apply, ...view, type: (text) => act(() => view.result.current[1](text)), wait: (ms) => act(() => { vi.advanceTimersByTime(ms); }) };
  };

  it('applies once after typing stops, not on every key', () => {
    const { apply, type, wait } = setup();
    type('b'); wait(100); type('bi'); wait(100); type('biryani');
    expect(apply).not.toHaveBeenCalled();
    wait(300);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith('biryani');
  });

  it('follows the URL without searching again', () => {
    const { apply, result, rerender, wait } = setup('pizza');
    rerender({ applied: '' });
    expect(result.current[0]).toBe('');
    wait(1000);
    expect(apply).not.toHaveBeenCalled();
  });
});

describe('Menu', () => {
  const setup = () => {
    const onEdit = vi.fn();
    render(
      <Menu label="Actions" trigger={({ toggle, props }) => <button type="button" onClick={toggle} {...props}>Open</button>}>
        <MenuItem onClick={onEdit}>Edit</MenuItem>
        <MenuItem onClick={() => {}}>Archive</MenuItem>
      </Menu>
    );
    return { onEdit, user: userEvent.setup(), trigger: screen.getByRole('button', { name: 'Open' }) };
  };

  it('works with the keyboard alone', async () => {
    const { user, trigger, onEdit } = setup();
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Archive' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes with Escape and when clicking elsewhere', async () => {
    const { user, trigger } = setup();
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.click(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('Tabs', () => {
  function Harness({ initial = 'a' }) {
    const [value, setValue] = useState(initial);
    return <Tabs label="Status" value={value} onChange={setValue} tabs={[{ value: 'a', label: 'All' }, { value: 'b', label: 'Open', count: 0 }, { value: 'c', label: 'Done' }]} />;
  }

  it('is one tab stop and switches with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: /Open/ })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Done' })).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it('stays reachable when the value matches no tab', () => {
    render(<Harness initial="unknown" />);
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('tabindex', '0');
  });
});

describe('form choices', () => {
  it('rates with arrow keys', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState(5);
      return <RatingInput value={value} onChange={setValue} />;
    }
    render(<Harness />);
    await user.tab();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('radio', { name: '4 stars' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: '1 star' }));
    expect(screen.getByRole('radio', { name: '1 star' })).toBeChecked();
  });

  it('exposes choice cards as named radios', async () => {
    const onChange = vi.fn();
    render(<><ChoiceCard name="pay" title="Cash" checked onChange={() => {}} /><ChoiceCard name="pay" title="Card" description="Online" checked={false} onChange={onChange} /></>);
    await userEvent.setup().click(screen.getByRole('radio', { name: /Card/ }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('shopping components', () => {
  it('keeps the quantity within its limits', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<QuantityStepper label="Quantity" value={1} min={1} max={2} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Decrease quantity' })).toBeDisabled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Increase quantity' }));
    expect(onChange).toHaveBeenCalledWith(2);
    rerender(<QuantityStepper label="Quantity" value={2} min={1} max={2} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Increase quantity' })).toBeDisabled();
  });

  it('shows only the charges that apply', () => {
    const money = (value) => `Rs ${value}`;
    const { container, rerender } = render(<PriceSummary money={money} pricing={{ subtotal: 100, discountTotal: 0, deliveryFee: 0, taxTotal: 0, total: 100 }} />);
    expect(container).not.toHaveTextContent(/Discount|Delivery|Tax/);
    rerender(<PriceSummary money={money} coupon={{ code: 'SAVE' }} pricing={{ subtotal: 100, discountTotal: 10, deliveryFee: 50, taxTotal: 5, taxInclusive: true, total: 140 }} />);
    expect(container).toHaveTextContent('Discount (SAVE)−Rs 10');
    expect(container).toHaveTextContent('Tax (included)');
    rerender(<PriceSummary money={money} pricing={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('replaces a broken picture and tries a new one', () => {
    const { container, rerender } = render(<ProductImage src="/a.webp" name="A" />);
    act(() => { container.querySelector('img').dispatchEvent(new Event('error')); });
    expect(container.querySelector('img')).toBeNull();
    rerender(<ProductImage src="/b.webp" name="A" />);
    expect(container.querySelector('img')).toHaveAttribute('src', '/b.webp');
  });
});

describe('page building blocks', () => {
  it('renders a disabled link button as a real disabled button', () => {
    const { rerender } = render(<MemoryRouter><Button to="/checkout">Checkout</Button></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Checkout' })).toHaveAttribute('href', '/checkout');
    rerender(<MemoryRouter><Button to="/checkout" disabled>Checkout</Button></MemoryRouter>);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checkout' })).toBeDisabled();
  });

  it('names the browser tab after the page', () => {
    const { unmount } = render(<PageHeader title="Orders" badge={<span>New</span>} />);
    expect(document.title).toBe('Orders · Veylora');
    expect(screen.getByRole('heading', { name: 'Orders' })).toBeInTheDocument();
    unmount();
    expect(document.title).toBe('Veylora');
  });

  it('hides paging controls for a single page', () => {
    const { rerender } = render(<Pagination meta={{ page: 1, limit: 10, total: 3, totalPages: 1 }} onPage={() => {}} />);
    expect(screen.getByText('1–3 of 3')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<Pagination meta={{ page: 2, limit: 10, total: 13, totalPages: 2 }} onPage={() => {}} />);
    expect(screen.getByText('11–13 of 13')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
});

describe('ErrorBoundary', () => {
  const Page = ({ error }) => { if (error) throw error; return <p>Page content</p>; };
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => vi.restoreAllMocks());

  it('recovers when the user goes to another page', () => {
    const { rerender } = render(<ErrorBoundary resetKey="/a"><Page error={new Error('boom')} /></ErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('This page ran into a problem');
    rerender(<ErrorBoundary resetKey="/b"><Page /></ErrorBoundary>);
    expect(screen.getByText('Page content')).toBeInTheDocument();
  });

  it('asks for a reload when a deploy replaced the page files', () => {
    render(<ErrorBoundary resetKey="/a"><Page error={new TypeError('Failed to fetch dynamically imported module: /x.js')} /></ErrorBoundary>);
    expect(screen.getByText('A new version is available')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

describe('useBusinessTheme', () => {
  const root = document.documentElement;

  it('themes the page while mounted and restores it afterwards', () => {
    const { rerender, unmount } = renderHook(({ theme }) => useBusinessTheme(theme), { initialProps: { theme: { primaryColor: '#ffd400', accentColor: '#112233', radius: 'sharp', density: 'compact' } } });
    expect(root.style.getPropertyValue('--brand')).toBe('#ffd400');
    expect(root.style.getPropertyValue('--brand-contrast')).toBe('#15151f');
    expect(root.dataset).toMatchObject({ radius: 'sharp', density: 'compact' });
    rerender({ theme: undefined });
    expect(root.style.getPropertyValue('--brand')).toBe('');
    rerender({ theme: { primaryColor: '#000000' } });
    unmount();
    expect(root.style.getPropertyValue('--brand')).toBe('');
    expect(root.dataset.radius).toBeUndefined();
  });
});
