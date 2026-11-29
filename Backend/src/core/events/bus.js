const { logger } = require('../logger');

/**
 * In-process event bus for automation (notifications, alerts, stats).
 * Handlers run after the response path (setImmediate) so a slow handler never blocks
 * the request; failures are logged. `flush()` lets tests await pending handlers.
 * For multi-instance deployments, replace `emit` with a durable queue publisher.
 */
const handlers = new Map();
const pending = new Set();

function on(event, handler) {
  if (!handlers.has(event)) handlers.set(event, []);
  handlers.get(event).push(handler);
}

function emit(event, payload) {
  const list = handlers.get(event) || [];
  for (const handler of list) {
    const task = new Promise((resolve) => {
      setImmediate(async () => {
        try {
          await handler(payload);
        } catch (error) {
          logger.error(`Event handler failed for ${event}`, { error });
        } finally {
          resolve();
        }
      });
    });
    pending.add(task);
    task.finally(() => pending.delete(task));
  }
}

async function flush() {
  while (pending.size > 0) {
    await Promise.all([...pending]);
  }
}

function reset() {
  handlers.clear();
}

module.exports = { on, emit, flush, reset };
