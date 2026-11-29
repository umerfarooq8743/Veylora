const express = require('express');
const { errors } = require('../../core/http/errors');
const { logger } = require('../../core/logger');

/*
 * Real-time delivery over Server-Sent Events. Each authenticated user may hold a few
 * open streams (tabs/devices); services call publish(userId, event, data).
 * In-process registry: for several API instances, fan out through Redis pub/sub.
 */
const MAX_STREAMS_PER_USER = 5;
const HEARTBEAT_MS = 25_000;
const clients = new Map();

function write(res, event, data) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch (error) {
    logger.warn('Realtime write failed', { error });
  }
}

function publish(userId, event, data) {
  const set = clients.get(String(userId));
  if (!set) return 0;
  for (const res of set) write(res, event, data);
  return set.size;
}

function connectionCount() {
  let total = 0;
  for (const set of clients.values()) total += set.size;
  return total;
}

/** Ends every open stream (graceful shutdown). */
function closeAll() {
  for (const set of clients.values()) {
    for (const res of set) {
      try {
        res.end();
      } catch {
        // already closed
      }
    }
  }
  clients.clear();
}

/** GET /api/me/stream — mounted behind `authenticate`. */
const router = express.Router();
router.get('/', (req, res) => {
  const key = String(req.user._id);
  const set = clients.get(key) || new Set();
  if (set.size >= MAX_STREAMS_PER_USER) throw errors.tooMany('Too many open live connections.');

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write('retry: 5000\n\n');
  write(res, 'ready', { at: new Date().toISOString() });

  set.add(res);
  clients.set(key, set);
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      // closed; cleanup below
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  req.on('close', () => {
    clearInterval(heartbeat);
    set.delete(res);
    if (set.size === 0) clients.delete(key);
  });
});

module.exports = { router, publish, connectionCount, closeAll };
