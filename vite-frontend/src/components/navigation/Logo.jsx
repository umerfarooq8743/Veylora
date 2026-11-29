import { useId } from 'react';

/**
 * Veylora mark — a rounded, folded-ribbon "V" on a glossy squircle with a warm glow
 * and an amber spark. Colours follow the active brand (`--brand`, `--accent`) so a
 * business's theme carries into its workspace; the defaults are Veylora's palette.
 */
export function LogoMark({ size = 32, className, title = 'Veylora' }) {
  const id = useId().replace(/:/g, '');
  const brand = 'var(--brand, #5b4cf0)';
  const accent = 'var(--accent, #f0a23b)';
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title} focusable="false">
      <defs>
        <linearGradient id={`${id}t`} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: `color-mix(in oklab, ${brand} 72%, white)` }} />
          <stop offset="0.5" style={{ stopColor: brand }} />
          <stop offset="1" style={{ stopColor: `color-mix(in oklab, ${brand} 58%, #0b0630)` }} />
        </linearGradient>
        <radialGradient id={`${id}g`} cx="54" cy="8" r="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: accent, stopOpacity: 0.9 }} />
          <stop offset="0.55" style={{ stopColor: '#ff7aa8', stopOpacity: 0.22 }} />
          <stop offset="1" style={{ stopColor: '#ff7aa8', stopOpacity: 0 }} />
        </radialGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.36" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}v`} x1="32" y1="16" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ebe7ff" />
        </linearGradient>
        <linearGradient id={`${id}k`} x1="48" y1="7" x2="57" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff1cf" />
          <stop offset="1" style={{ stopColor: accent }} />
        </linearGradient>
        <filter id={`${id}d`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#1a0f5c" floodOpacity="0.42" />
        </filter>
      </defs>
      <title>{title}</title>
      {/* Tile, warm glow and glossy sheen */}
      <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#${id}t)`} />
      <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#${id}g)`} />
      <path d="M2 20C2 10 10 2 20 2h24c10 0 18 8 18 18v6C46 22 22 22 2 30z" fill={`url(#${id}s)`} />
      {/* The V: back arm (fold) and front arm */}
      <g filter={`url(#${id}d)`} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="7.6">
        <path d="M19.5 17.5 32 45.5" stroke="#ffffff" strokeOpacity="0.62" />
        <path d="M44.5 17.5 32 45.5" stroke={`url(#${id}v)`} />
      </g>
      {/* Spark */}
      <path d="m52.5 6.9 1.35 3.25 3.25 1.35-3.25 1.35-1.35 3.25-1.35-3.25-3.25-1.35 3.25-1.35z" fill={`url(#${id}k)`} />
      <rect x="3" y="3" width="58" height="58" rx="17" fill="none" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1.5" />
    </svg>
  );
}

/** Mark + wordmark lockup. */
export function Logo({ size = 32, showWordmark = true }) {
  return (
    <span className="logo">
      <span className="logo__mark"><LogoMark size={size} /></span>
      {showWordmark && <span className="logo__word">Veylora</span>}
    </span>
  );
}
