const { config } = require('../config/env');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const SENSITIVE_KEY = /pass(word)?|token|secret|authorization|cookie|card|cvv|hash/i;

function redact(value, depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 4) return value;
  if (value instanceof Error) {
    return { name: value.name, message: value.message, ...(config.isProduction ? {} : { stack: value.stack }) };
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, SENSITIVE_KEY.test(key) ? '[redacted]' : redact(item, depth + 1)])
  );
}

function write(level, message, meta) {
  if (LEVELS[level] < LEVELS[config.logLevel]) return;
  const entry = { level, time: new Date().toISOString(), message, ...(meta ? { meta: redact(meta) } : {}) };
  const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
  if (config.isProduction) {
    stream.write(`${JSON.stringify(entry)}\n`);
  } else {
    stream.write(`[${entry.time}] ${level.toUpperCase()} ${message}${meta ? ` ${JSON.stringify(entry.meta)}` : ''}\n`);
  }
}

const logger = {
  debug: (message, meta) => write('debug', message, meta),
  info: (message, meta) => write('info', message, meta),
  warn: (message, meta) => write('warn', message, meta),
  error: (message, meta) => write('error', message, meta),
  redact
};

module.exports = { logger };
