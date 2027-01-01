import { useId, useMemo, useRef, useState } from 'react';
import { Segmented } from '../ui/Field';
import { BarChart3, Table2 } from 'lucide-react';
import { useElementWidth } from '../../hooks';

/*
 * Lightweight SVG charts following the Veylora chart spec:
 * single series per chart (one y-axis), 2px lines, 10% area wash, bars <= 24px with a
 * 4px rounded data-end and square baseline, hairline recessive grid, end-dot with a
 * 2px surface ring, crosshair + tooltip on hover/focus, and a table view for every chart.
 */

function niceTicks(max, count = 4, integer = false) {
  if (max <= 0) return [0, 1];
  const raw = Math.max(max / count, integer ? 1 : 0);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= raw && (!integer || Number.isInteger(candidate))) || raw;
  const ticks = [];
  for (let value = 0; value <= max + step * 0.001; value += step) ticks.push(Math.round(value * 100) / 100);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

function compact(value) {
  const abs = Math.abs(value);
  if (abs >= 10_000) return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  return new Intl.NumberFormat('en').format(Math.round(value));
}

/** Wraps a chart with an accessible chart/table toggle. */
export function ChartFrame({ title, table, children, height }) {
  const [view, setView] = useState('chart');
  return (
    <div className="stack stack--sm">
      <div className="row row--between">
        <span className="sr-only">{title}</span>
        <div style={{ marginLeft: 'auto' }}>
          <Segmented
            label={`${title} view`}
            value={view}
            onChange={setView}
            options={[{ value: 'chart', label: 'Chart', icon: BarChart3 }, { value: 'table', label: 'Table', icon: Table2 }]}
          />
        </div>
      </div>
      {view === 'chart' ? children : <div className="table-wrap" style={{ maxHeight: height || 280 }}>{table}</div>}
    </div>
  );
}

function DataTableView({ data, xLabel, yLabel, formatX, formatY }) {
  return (
    <table className="table">
      <thead>
        <tr><th>{xLabel}</th><th className="col-num">{yLabel}</th></tr>
      </thead>
      <tbody>
        {data.map((point) => (
          <tr key={point.x}><td>{formatX(point.x)}</td><td className="col-num">{formatY(point.y)}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

const MARGIN = { top: 12, right: 12, bottom: 28, left: 44 };
const AXIS_TEXT = { fontSize: 11, fill: 'var(--text-3)' };

/** Drawing area in real pixels, so axis text keeps its size on phones and narrow cards. */
function useChartArea(height) {
  const [ref, width] = useElementWidth(640);
  return { ref, width, innerW: Math.max(1, width - MARGIN.left - MARGIN.right), innerH: height - MARGIN.top - MARGIN.bottom };
}

/** Whether point `i` gets a date label: as many as fit, always including the last one. */
function hasLabel(i, count, innerW) {
  const step = Math.max(1, Math.ceil(count / Math.max(2, Math.floor(innerW / 84))));
  return i === count - 1 || (i % step === 0 && (count - 1 - i) * (innerW / count) >= 48);
}

function ValueAxis({ ticks, y, width }) {
  return ticks.map((tick) => (
    <g key={tick}>
      <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} stroke="var(--chart-grid)" strokeWidth="1" />
      <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="tabular" {...AXIS_TEXT}>{compact(tick)}</text>
    </g>
  ));
}

function useHover(count) {
  const [index, setIndex] = useState(null);
  const onKeyDown = (event) => {
    if (!count) return;
    if (event.key === 'ArrowRight') setIndex((value) => Math.min(count - 1, (value ?? -1) + 1));
    if (event.key === 'ArrowLeft') setIndex((value) => Math.max(0, (value ?? count) - 1));
    if (event.key === 'Escape') setIndex(null);
  };
  return { index, setIndex, onKeyDown };
}

/** Single-series area/line chart for change over time. data: [{ x, y }] */
export function AreaChart({ data, title, height = 240, xLabel = 'Date', yLabel = 'Value', formatX = (x) => x, formatY = compact }) {
  const gradientId = useId();
  const svgRef = useRef(null);
  const { ref, width, innerW, innerH } = useChartArea(height);
  const max = Math.max(0, ...data.map((point) => point.y));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const x = (i) => MARGIN.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (value) => MARGIN.top + innerH - (value / top) * innerH;
  const { index, setIndex, onKeyDown } = useHover(data.length);

  const path = useMemo(() => data.map((point, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(point.y).toFixed(1)}`).join(' '), [data, top, innerW, innerH]); // eslint-disable-line react-hooks/exhaustive-deps
  const area = data.length ? `${path} L${x(data.length - 1)},${MARGIN.top + innerH} L${x(0)},${MARGIN.top + innerH} Z` : '';
  const last = data.length - 1;

  const handleMove = (event) => {
    const rect = svgRef.current.getBoundingClientRect();
    const relative = ((event.clientX - rect.left) / rect.width) * width - MARGIN.left;
    setIndex(Math.max(0, Math.min(last, Math.round((relative / innerW) * last))));
  };

  return (
    <ChartFrame title={title} table={<DataTableView data={data} xLabel={xLabel} yLabel={yLabel} formatX={formatX} formatY={formatY} />} height={height}>
      <div className="chart" ref={ref} style={{ height }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${title}. Use left and right arrow keys to inspect values.`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerMove={handleMove}
          onPointerLeave={() => setIndex(null)}
          onBlur={() => setIndex(null)}
          style={{ touchAction: 'pan-y' }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.14" />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <ValueAxis ticks={ticks} y={y} width={width} />
          {data.map((point, i) =>
            hasLabel(i, data.length, innerW) ? (
              <text key={point.x} x={x(i)} y={height - 8} textAnchor={i === last ? 'end' : i === 0 ? 'start' : 'middle'} {...AXIS_TEXT}>{formatX(point.x, true)}</text>
            ) : null
          )}
          {data.length > 0 && (
            <>
              <path d={area} fill={`url(#${gradientId})`} />
              <path d={path} fill="none" stroke="var(--chart-1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={x(last)} cy={y(data[last].y)} r="4" fill="var(--chart-1)" stroke="var(--surface)" strokeWidth="2" />
            </>
          )}
          {index !== null && data[index] && (
            <g pointerEvents="none">
              <line x1={x(index)} x2={x(index)} y1={MARGIN.top} y2={MARGIN.top + innerH} stroke="var(--text-3)" strokeWidth="1" />
              <circle cx={x(index)} cy={y(data[index].y)} r="5" fill="var(--chart-1)" stroke="var(--surface)" strokeWidth="2" />
            </g>
          )}
        </svg>
        {index !== null && data[index] && (
          <div className="chart-tooltip" style={{ left: `${(x(index) / width) * 100}%`, top: `${(y(data[index].y) / height) * 100}%` }} role="status">
            <div className="subtle">{formatX(data[index].x)}</div>
            <strong className="tabular">{formatY(data[index].y)}</strong>
          </div>
        )}
      </div>
    </ChartFrame>
  );
}

/** Single-series column chart for counts per period. */
export function ColumnChart({ data, title, height = 220, xLabel = 'Date', yLabel = 'Count', formatX = (x) => x, formatY = compact, integer = true }) {
  const { ref, width, innerW, innerH } = useChartArea(height);
  const max = Math.max(0, ...data.map((point) => point.y));
  const ticks = niceTicks(max, 4, integer);
  const top = ticks[ticks.length - 1] || 1;
  const band = innerW / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(24, band - 2));
  const y = (value) => MARGIN.top + innerH - (value / top) * innerH;
  const { index, setIndex, onKeyDown } = useHover(data.length);
  const radius = Math.min(4, barW / 2);

  return (
    <ChartFrame title={title} table={<DataTableView data={data} xLabel={xLabel} yLabel={yLabel} formatX={formatX} formatY={formatY} />} height={height}>
      <div className="chart" ref={ref} style={{ height }}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}. Use left and right arrow keys to inspect values.`} tabIndex={0} onKeyDown={onKeyDown} onPointerLeave={() => setIndex(null)} onBlur={() => setIndex(null)}>
          <ValueAxis ticks={ticks} y={y} width={width} />
          {data.map((point, i) => {
            const cx = MARGIN.left + band * i + band / 2;
            const h = Math.max(0, MARGIN.top + innerH - y(point.y));
            const x0 = cx - barW / 2;
            const y0 = MARGIN.top + innerH - h;
            const r = Math.min(radius, h);
            const d = h > 0 ? `M${x0},${MARGIN.top + innerH} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + barW - r} Q${x0 + barW},${y0} ${x0 + barW},${y0 + r} V${MARGIN.top + innerH} Z` : '';
            return (
              <g key={point.x} onPointerEnter={() => setIndex(i)}>
                <rect x={MARGIN.left + band * i} y={MARGIN.top} width={band} height={innerH} fill="transparent" />
                {d && <path d={d} fill="var(--chart-1)" opacity={index === null || index === i ? 1 : 0.45} />}
                {hasLabel(i, data.length, innerW) && (
                  <text x={cx} y={height - 8} textAnchor="middle" {...AXIS_TEXT}>{formatX(point.x, true)}</text>
                )}
              </g>
            );
          })}
        </svg>
        {index !== null && data[index] && (
          <div className="chart-tooltip" style={{ left: `${((MARGIN.left + band * index + band / 2) / width) * 100}%`, top: `${(y(data[index].y) / height) * 100}%` }} role="status">
            <div className="subtle">{formatX(data[index].x)}</div>
            <strong className="tabular">{formatY(data[index].y)}</strong>
          </div>
        )}
      </div>
    </ChartFrame>
  );
}

/** Ranked horizontal bars with text-token labels (top products, branches, statuses). */
export function BarList({ items, formatValue = compact, emptyText = 'No data for this period.' }) {
  if (!items.length) return <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{emptyText}</p>;
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <ul className="bar-list list-plain">
      {items.map((item) => (
        <li key={item.key ?? item.label} className="bar-list__row">
          <span className="truncate">{item.label}</span>
          <strong className="tabular">{formatValue(item.value)}</strong>
          <div className="bar-list__track" aria-hidden="true">
            <div className="bar-list__fill" style={{ width: `${(item.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
