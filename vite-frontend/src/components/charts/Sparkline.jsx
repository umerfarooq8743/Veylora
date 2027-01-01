import { useId } from 'react';

/**
 * Tiny single-series trend line for stat tiles (decorative; the tile's value and the
 * full chart carry the data, so it is hidden from assistive technology).
 */
export function Sparkline({ values = [], width = 120, height = 36 }) {
  const gradientId = useId();
  if (values.length < 2 || values.every((value) => value === 0)) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const x = (index) => (index / (values.length - 1)) * (width - 4);
  const y = (value) => height - 3 - ((value - min) / span) * (height - 6);
  const last = values.length - 1;
  const line = values.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  return (
    <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.18" />
          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${x(last)},${height} L0,${height} Z`} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke="var(--chart-1)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(last)} cy={y(values[last])} r="3" fill="var(--chart-1)" stroke="var(--surface)" strokeWidth="2" />
    </svg>
  );
}
