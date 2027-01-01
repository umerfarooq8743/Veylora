import { FULFILLMENT_TYPE, ORDER_STATUS } from '../constants/enums';

/** @typedef {import('../types/models').Workflow} Workflow */

const S = ORDER_STATUS;

/** Used only when the API response carries no workflow. @type {Workflow} */
const DEFAULT_WORKFLOW = {
  transitions: {
    [S.PENDING]: [S.CONFIRMED],
    [S.CONFIRMED]: [S.PREPARING],
    [S.PREPARING]: [S.READY],
    [S.PROCESSING]: [S.READY],
    [S.IN_PROGRESS]: [S.COMPLETED],
    [S.READY]: [S.OUT_FOR_DELIVERY, S.COMPLETED],
    [S.OUT_FOR_DELIVERY]: [S.COMPLETED]
  },
  deliveryOnly: [S.OUT_FOR_DELIVERY]
};

/**
 * The normal next step from a status. Cancelling is never "next"; pickup orders skip
 * delivery-only steps and delivery orders prefer them.
 * @param {Workflow | undefined} workflow
 * @param {string} status
 * @param {string} [fulfillmentType]
 * @returns {string | null}
 */
export function nextStep(workflow, status, fulfillmentType) {
  const forward = (workflow?.transitions?.[status] || []).filter((candidate) => candidate !== S.CANCELLED);
  const deliveryOnly = workflow?.deliveryOnly || [];
  if (fulfillmentType === FULFILLMENT_TYPE.DELIVERY) return forward.find((candidate) => deliveryOnly.includes(candidate)) || forward[0] || null;
  return forward.find((candidate) => !deliveryOnly.includes(candidate)) || null;
}

/**
 * The suggested next status for an order, or null when it is finished.
 * @param {Workflow | undefined} workflow
 * @param {{ status: string, fulfillment?: { type?: string } }} order
 */
export const nextStatus = (workflow, order) => nextStep(workflow, order.status, order.fulfillment?.type);

/**
 * Steps to show for an order: everything it really went through, then the normal way
 * forward from there. Using the history keeps the current status on the path even when
 * staff took a shortcut.
 * @param {Workflow | undefined} workflow
 * @param {string} [fulfillmentType]
 * @param {{ status?: string, history?: { status: string }[] }} [progress]
 * @returns {string[]}
 */
export function happyPath(workflow, fulfillmentType, { status, history = [] } = {}) {
  const source = workflow?.transitions ? workflow : DEFAULT_WORKFLOW;
  const extend = (/** @type {string[]} */ start) => {
    const path = new Set(start);
    for (let next = nextStep(source, start[start.length - 1], fulfillmentType); next && !path.has(next); next = nextStep(source, next, fulfillmentType)) path.add(next);
    return [...path];
  };
  const reached = [...new Set([...history.map((event) => event.status), status])].filter((key) => key && key !== S.CANCELLED);
  if (history.length && reached.length) return extend(/** @type {string[]} */ (reached));
  const standard = extend([S.PENDING]);
  return !status || status === S.CANCELLED || standard.includes(status) ? standard : extend([S.PENDING, status]);
}

/** Whole minutes since a timestamp, never negative. @param {string | number | Date} value */
export function minutesSince(value, now = Date.now()) {
  return Math.max(0, Math.floor((now - new Date(value).getTime()) / 60000));
}

/** "12 min", "3h 05m", "2d 4h". @param {number} minutes */
export function formatElapsed(minutes) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
}
