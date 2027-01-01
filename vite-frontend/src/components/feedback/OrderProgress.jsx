import { Check, X } from 'lucide-react';
import { FULFILLMENT_TYPE, ORDER_STATUS } from '../../constants/enums';
import { orderStatusMeta } from '../../constants/status';
import { happyPath } from '../../utils/workflow';
import { cx } from '../../utils/format';

/**
 * Visual order progress. Shows each step with its timestamp; cancelled orders show where
 * the order stopped. Horizontal on wide screens, vertical on phones.
 */
export function OrderProgress({ status, workflow, history = [], fulfillmentType = FULFILLMENT_TYPE.DELIVERY, formatTime }) {
  const steps = happyPath(workflow, fulfillmentType, { status, history });
  const reached = new Map(history.map((event) => [event.status, event.at]));
  const cancelled = status === ORDER_STATUS.CANCELLED;
  const currentIndex = cancelled ? steps.findLastIndex((step) => reached.has(step)) : steps.indexOf(status);
  const time = (step) => (formatTime && reached.get(step) ? <small>{formatTime(reached.get(step))}</small> : null);

  return (
    <ol className={cx('stepper', cancelled && 'stepper--cancelled')} aria-label="Order progress">
      {steps.map((step, index) => {
        const done = index < currentIndex || (index === currentIndex && (status === ORDER_STATUS.COMPLETED || cancelled));
        const current = index === currentIndex && !done;
        return (
          <li key={step} className={cx('stepper__step', done && 'is-done', current && 'is-current')} aria-current={current ? 'step' : undefined}>
            <span className="stepper__dot" aria-hidden="true">{done ? <Check /> : index + 1}</span>
            <span className="stepper__text">
              <strong>{orderStatusMeta(step, workflow).label}</strong>
              {time(step)}
            </span>
          </li>
        );
      })}
      {cancelled && (
        <li className="stepper__step is-cancelled" aria-current="step">
          <span className="stepper__dot" aria-hidden="true"><X /></span>
          <span className="stepper__text">
            <strong>{orderStatusMeta(status, workflow).label}</strong>
            {time(status)}
          </span>
        </li>
      )}
    </ol>
  );
}
