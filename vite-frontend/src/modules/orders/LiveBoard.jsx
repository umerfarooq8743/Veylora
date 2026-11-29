import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bell, BellOff, Clock, Maximize2, Minimize2, Radio, Store, Truck } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { useRealtime, useRealtimeStatus } from '../../app/providers/RealtimeProvider';
import { useInterval, useLocalStorage, useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Badge, EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/Display';
import { orderStatusMeta } from '../../constants/status';
import { cx } from '../../utils/format';

/** First forward transition for an order (skips cancel and delivery-only steps for pickup). */
export function nextStatus(workflow, order) {
  const options = workflow?.transitions?.[order.status] || [];
  return options.find((status) => status !== 'cancelled' && !(workflow.deliveryOnly?.includes(status) && order.fulfillment?.type !== 'delivery')) || null;
}

/** Minutes since a timestamp. */
export function minutesSince(value, now = Date.now()) {
  return Math.max(0, Math.floor((now - new Date(value).getTime()) / 60000));
}

/** "12 min", "3h 05m", "2d 4h". */
export function formatElapsed(minutes) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
}

function playChime() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContextClass();
    [880, 1320].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      oscillator.type = 'sine';
      gain.gain.setValueAtTime(0.0001, context.currentTime + index * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + index * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + index * 0.16 + 0.3);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + index * 0.16);
      oscillator.stop(context.currentTime + index * 0.16 + 0.32);
    });
  } catch {
    // Audio unavailable (autoplay policy or unsupported); the visual alert still shows.
  }
}

function OrderTicket({ order, workflow, money, canAdvance, onAdvance, pending, now, base }) {
  const minutes = minutesSince(order.createdAt, now);
  const next = nextStatus(workflow, order);
  const urgency = minutes >= 40 ? 'danger' : minutes >= 20 ? 'warning' : 'ok';
  return (
    <article className={cx('ticket', `ticket--${urgency}`)} aria-label={`Order ${order.orderNumber}`}>
      <header className="ticket__head">
        <Link to={`${base}/orders/${order._id}`} className="ticket__number">{order.orderNumber}</Link>
        <span className={cx('ticket__timer', `ticket__timer--${urgency}`)} title="Time since the order was placed"><Clock aria-hidden="true" />{formatElapsed(minutes)}</span>
      </header>
      <div className="ticket__customer">
        <strong className="truncate">{order.customer?.name}</strong>
        <Badge>{order.fulfillment?.type === 'delivery' ? <><Truck />Delivery</> : <><Store />Pickup</>}</Badge>
      </div>
      <ul className="ticket__items list-plain">
        {order.items.slice(0, 6).map((item) => (
          <li key={item._id}>
            <span className="ticket__qty">{item.quantity}×</span>
            <span className="truncate">{item.name}{item.variantName ? ` (${item.variantName})` : ''}</span>
          </li>
        ))}
        {order.items.length > 6 && <li className="subtle">+{order.items.length - 6} more</li>}
      </ul>
      {order.notes && <p className="ticket__note">“{order.notes}”</p>}
      <footer className="ticket__foot">
        <span className="tabular">{money(order.pricing.total)}</span>
        {canAdvance && next && (
          <Button size="sm" variant="primary" iconRight={ArrowRight} loading={pending} onClick={() => onAdvance(order, next)}>
            {orderStatusMeta(next, workflow).label}
          </Button>
        )}
      </footer>
    </article>
  );
}

export function LiveBoardPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const live = useRealtimeStatus();
  const [soundOn, setSoundOn] = useLocalStorage('veylora.board.sound', true);
  const [fullscreen, setFullscreen] = useState(false);
  const [pendingId, setPendingId] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const boardRef = useRef(null);

  const columns = useMemo(() => (ws.workflow?.statuses || []).filter((status) => !status.terminal), [ws.workflow]);
  const statusList = columns.map((column) => column.key).join(',');
  const { data, loading, error, reload } = useQuery(
    (signal) => api.list(`/businesses/${ws.businessId}/orders`, { status: statusList, limit: 100, sort: 'createdAt', branchId: ws.branchId || undefined }, { signal }),
    [ws.businessId, statusList, ws.branchId]
  );

  useInterval(() => setNow(Date.now()), 30_000);
  useInterval(reload, live ? 60_000 : 20_000);

  useRealtime((event, payload) => {
    if (event === 'order.updated' && String(payload.businessId) === String(ws.businessId)) {
      reload();
      if (payload.change === 'placed' && soundOn) playChime();
    }
  });

  const advance = useCallback(
    async (order, status) => {
      setPendingId(order._id);
      try {
        await api.post(`/businesses/${ws.businessId}/orders/${order._id}/status`, { status });
        await reload();
      } catch (err) {
        toast.fromError(err, 'Could not update the order');
      } finally {
        setPendingId(null);
      }
    },
    [ws.businessId, reload, toast]
  );

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else boardRef.current?.requestFullscreen?.();
  };

  const grouped = useMemo(() => {
    const map = Object.fromEntries(columns.map((column) => [column.key, []]));
    for (const order of data?.items || []) map[order.status]?.push(order);
    return map;
  }, [columns, data]);

  const canAdvance = ws.can('orders.update_status');
  const total = data?.items?.length || 0;

  return (
    <div ref={boardRef} className={cx('board-page', fullscreen && 'board-page--full')}>
      <PageHeader
        title="Live orders"
        description={`${total} open order${total === 1 ? '' : 's'} · oldest first`}
        actions={
          <>
            <span className={cx('live-pill', live && 'is-live')} title={live ? 'Receiving live updates' : 'Reconnecting… refreshing every 20 seconds'}>
              <Radio aria-hidden="true" />{live ? 'Live' : 'Reconnecting'}
            </span>
            <Button iconOnly icon={soundOn ? Bell : BellOff} onClick={() => setSoundOn(!soundOn)} aria-label={soundOn ? 'Mute new-order sound' : 'Play a sound for new orders'} aria-pressed={soundOn} />
            <Button icon={fullscreen ? Minimize2 : Maximize2} onClick={toggleFullscreen}>{fullscreen ? 'Exit full screen' : 'Kitchen mode'}</Button>
          </>
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <div className="board">{columns.map((column) => <Skeleton key={column.key} height={320} />)}</div>
      ) : total === 0 ? (
        <EmptyState icon={Radio} title="No open orders" description="New orders appear here instantly. Keep this screen open in the kitchen." />
      ) : (
        <div className="board" role="list" aria-label="Orders by status">
          {columns.map((column) => (
            <section key={column.key} className="board__column" role="listitem" aria-label={`${column.label}: ${grouped[column.key].length}`}>
              <header className="board__column-head">
                <Badge tone={column.tone} dot>{column.label}</Badge>
                <span className="board__count">{grouped[column.key].length}</span>
              </header>
              <div className="board__list">
                {grouped[column.key].map((order) => (
                  <OrderTicket key={order._id} order={order} workflow={ws.workflow} money={ws.money} canAdvance={canAdvance} onAdvance={advance} pending={pendingId === order._id} now={now} base={ws.base} />
                ))}
                {grouped[column.key].length === 0 && <p className="board__empty">Nothing here</p>}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
