import { Check, X } from 'lucide-react';
import { orderStatusMeta } from '../../constants/status';
import { cx } from '../../utils/format';

const DEFAULT_PATH = ['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed'];

/** Derives the "happy path" of a workflow (first non-cancel transition at each step). */
export function happyPath(workflow, fulfillmentType) {
  if (!workflow?.transitions) return DEFAULT_PATH.filter((status) => fulfillmentType === 'delivery' || status !== 'out_for_delivery');
  const path = ['pending'];
  const seen = new Set(path);
  let current = 'pending';
  while (current && path.length < 12) {
    const next = (workflow.transitions[current] || []).find(
      (status) => status !== 'cancelled' && !seen.has(status) && !(workflow.deliveryOnly?.includes(status) && fulfillmentType !== 'delivery')
    );
    if (!next) break;
    path.push(next);
    seen.add(next);
    current = next;
  }
  return path;
}

/**
 * Visual order progress. Shows each step with its timestamp; cancelled orders show where
 * the order stopped. Horizontal on wide screens, vertical on phones.
 */
export function OrderProgress({ status, workflow, history = [], fulfillmentType = 'delivery', formatTime }) {
  const steps = happyPath(workflow, fulfillmentType);
  const reached = new Map(history.map((event) => [event.status, event.at]));
  const cancelled = status === 'cancelled';
  const currentIndex = cancelled ? steps.findLastIndex((step) => reached.has(step)) : steps.indexOf(status);

  return (
    <ol className={cx('stepper', cancelled && 'stepper--cancelled')} aria-label="Order progress">
      {steps.map((step, index) => {
        const done = index < currentIndex || (index === currentIndex && (status === 'completed' || cancelled));
        const current = index === currentIndex && !done;
        const meta = orderStatusMeta(step, workflow);
        return (
          <li key={step} className={cx('stepper__step', done && 'is-done', current && 'is-current')} aria-current={current ? 'step' : undefined}>
            <span className="stepper__dot" aria-hidden="true">{done ? <Check /> : index + 1}</span>
            <span className="stepper__text">
              <strong>{meta.label}</strong>
              {reached.get(step) && formatTime && <small>{formatTime(reached.get(step))}</small>}
            </span>
          </li>
        );
      })}
      {cancelled && (
        <li className="stepper__step is-cancelled" aria-current="step">
          <span className="stepper__dot" aria-hidden="true"><X /></span>
          <span className="stepper__text">
            <strong>Cancelled</strong>
            {reached.get('cancelled') && formatTime && <small>{formatTime(reached.get('cancelled'))}</small>}
          </span>
        </li>
      )}
    </ol>
  );
}
