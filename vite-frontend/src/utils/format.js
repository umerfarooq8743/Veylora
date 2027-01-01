/** Locale- and currency-aware formatting helpers (cached Intl instances). */
const cache = new Map();

function formatter(key, factory) {
  if (!cache.has(key)) cache.set(key, factory());
  return cache.get(key);
}

export function formatMoney(value, currency = 'PKR', locale = 'en-PK', { compact = false } = {}) {
  const amount = Number(value || 0);
  const fractionDigits = Number.isInteger(amount) ? 0 : 2;
  try {
    return formatter(`money:${currency}:${locale}:${compact}:${fractionDigits}`, () =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        notation: compact ? 'compact' : 'standard',
        minimumFractionDigits: compact ? 0 : fractionDigits,
        maximumFractionDigits: compact ? 1 : 2
      })
    ).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString()}`;
  }
}

export function formatNumber(value, locale = 'en-PK', options = {}) {
  return formatter(`num:${locale}:${JSON.stringify(options)}`, () => new Intl.NumberFormat(locale, options)).format(Number(value || 0));
}

export function formatPercent(value, locale = 'en-PK') {
  if (value === null || value === undefined) return '—';
  return formatter(`pct:${locale}`, () => new Intl.NumberFormat(locale, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })).format(value) + '%';
}

export function formatDate(value, locale = 'en-PK', options = /** @type {Intl.DateTimeFormatOptions} */ ({ dateStyle: 'medium' }), timeZone) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return formatter(`date:${locale}:${timeZone}:${JSON.stringify(options)}`, () => new Intl.DateTimeFormat(locale, { ...options, timeZone })).format(date);
}

export function formatDateTime(value, locale = 'en-PK', timeZone) {
  return formatDate(value, locale, { dateStyle: 'medium', timeStyle: 'short' }, timeZone);
}

export function formatRelative(value, locale = 'en') {
  if (!value) return '—';
  const diff = (new Date(value).getTime() - Date.now()) / 1000;
  const rtf = formatter(`rel:${locale}`, () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }));
  /** @type {Array<[Intl.RelativeTimeFormatUnit, number]>} */
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60]
  ];
  for (const [unit, seconds] of units) {
    if (Math.abs(diff) >= seconds) return rtf.format(Math.round(diff / seconds), unit);
  }
  return rtf.format(Math.round(diff), 'second');
}

export function initials(name = '') {
  return (
    String(name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || '?'
  );
}

/** Readable text for a stored key: `home_chef` -> `Home chef`. */
export function sentenceCase(value = '') {
  return String(value).replace(/_/g, ' ').replace(/^\w/, (char) => char.toUpperCase());
}

const RTL_LANGS = new Set(['ar', 'ur', 'fa', 'he', 'ps', 'sd']);
export function directionFor(locale = 'en', setting = 'auto') {
  if (setting === 'rtl' || setting === 'ltr') return setting;
  return RTL_LANGS.has(String(locale).split('-')[0]) ? 'rtl' : 'ltr';
}

export function cx(...classes) {
  return classes.filter(Boolean).join(' ');
}

/** Resolves image URLs: absolute URLs pass through, /uploads paths use the API origin. */
export function assetUrl(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  const base = import.meta.env.VITE_ASSET_BASE_URL || '';
  return `${base}${url}`;
}

export function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Date presets used by dashboard and report filters. */
export function rangePreset(key) {
  const now = new Date();
  const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = 24 * 3600 * 1000;
  switch (key) {
    case 'today':
      return { from: startOfDay(now), to: now };
    case 'yesterday': {
      const start = new Date(startOfDay(now).getTime() - day);
      return { from: start, to: new Date(startOfDay(now).getTime() - 1) };
    }
    case '7d':
      return { from: new Date(startOfDay(now).getTime() - 6 * day), to: now };
    case '90d':
      return { from: new Date(startOfDay(now).getTime() - 89 * day), to: now };
    case '30d':
    default:
      return { from: new Date(startOfDay(now).getTime() - 29 * day), to: now };
  }
}

export function toDateInput(date) {
  if (!date) return '';
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Deterministic, muted gradient for a name (avatars, covers). White text stays readable on every hue. */
export function colorFor(name = '') {
  let hash = 0;
  for (const char of String(name)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return `linear-gradient(135deg, hsl(${hue} 42% 33%), hsl(${(hue + 28) % 360} 46% 23%))`;
}
