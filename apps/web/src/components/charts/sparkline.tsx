import { cn } from '@/lib/utils';

/**
 * Tiny inline latency trend (e.g. last 20 checks). Plain SVG: cheap enough to render
 * in every table row. Null values (failed checks) are drawn as red dots on the baseline.
 */
export function Sparkline({
  values,
  width = 96,
  height = 28,
  className,
  label = 'Latency trend',
}: {
  values: (number | null)[];
  width?: number;
  height?: number;
  className?: string;
  label?: string;
}) {
  const nums = values.filter((v): v is number => v !== null);
  if (values.length < 2 || nums.length === 0) {
    return (
      <svg
        width={width}
        height={height}
        className={className}
        role="img"
        aria-label={`${label}: no data`}
      >
        <line
          x1={0}
          x2={width}
          y1={height / 2}
          y2={height / 2}
          stroke="var(--border)"
          strokeDasharray="3 3"
        />
      </svg>
    );
  }

  const pad = 2;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const x = (i: number) => pad + (i * (width - pad * 2)) / (values.length - 1);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);

  const points = values
    .map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`))
    .filter(Boolean)
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('overflow-visible', className)}
      role="img"
      aria-label={`${label}: ${Math.round(min)}–${Math.round(max)} ms`}
    >
      <polyline
        points={points}
        fill="none"
        stroke="var(--chart-2)"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {values.map((v, i) =>
        v === null ? (
          <circle key={i} cx={x(i)} cy={height - pad} r={2} fill="var(--status-down)" />
        ) : null,
      )}
    </svg>
  );
}
