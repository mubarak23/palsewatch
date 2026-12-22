'use client';

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  type TooltipContentProps,
  type TooltipValueType,
  XAxis,
  YAxis,
} from 'recharts';
import { type ChartRange, formatChartTick, formatChartTooltip } from '@/lib/date';
import { formatMs } from '@/lib/format';

export interface ResponseTimePoint {
  t: string;
  avgMs: number | null;
  /** Dashed line: p95 on the dashboard, max on monitor details. */
  p95Ms?: number | null;
  maxMs?: number | null;
  /** Failed checks in the bucket; rendered as red dots when > 0. */
  failures?: number;
}

type Row = ResponseTimePoint & { failureMarker: number | null };

function ChartTooltip({ active, payload }: TooltipContentProps<TooltipValueType, string | number>) {
  const row = payload?.[0]?.payload as Row | undefined;
  if (!active || !row) return null;
  const secondary = row.p95Ms ?? row.maxMs;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 font-medium">{formatChartTooltip(row.t)}</p>
      <p>
        <span className="text-muted-foreground">Avg</span> {formatMs(row.avgMs)}
      </p>
      {secondary !== undefined && (
        <p>
          <span className="text-muted-foreground">{row.p95Ms !== undefined ? 'P95' : 'Max'}</span>{' '}
          {formatMs(secondary)}
        </p>
      )}
      {!!row.failures && (
        <p className="text-status-down">
          {row.failures} failed check{row.failures === 1 ? '' : 's'}
        </p>
      )}
    </div>
  );
}

/** Avg response time as an area, p95 (or max) as a dashed line, failures as red dots. */
export function ResponseTimeChart({
  data,
  range,
  height = 300,
  secondary = 'p95Ms',
  connectNulls = true,
}: {
  data: ResponseTimePoint[];
  range: ChartRange;
  height?: number;
  secondary?: 'p95Ms' | 'maxMs';
  /**
   * Draw lines across empty buckets. Turn off only when every bucket should hold a check,
   * so an empty one is a real gap (e.g. the monitor was paused).
   */
  connectNulls?: boolean;
}) {
  const rows: Row[] = data.map((d) => ({
    ...d,
    failureMarker: d.failures ? (d.avgMs ?? 0) : null,
  }));
  const hasFailures = rows.some((r) => r.failureMarker !== null);

  return (
    <div style={{ height }} className="w-full" role="img" aria-label="Response time chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="pw-avg-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.35} />
              <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="t"
            tickFormatter={(v: string) => formatChartTick(v, range)}
            tickLine={false}
            axisLine={false}
            minTickGap={32}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
          />
          <YAxis
            width={56}
            tickFormatter={(v: number) => formatMs(v)}
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
          />
          <Tooltip content={ChartTooltip} cursor={{ stroke: 'var(--border)' }} />
          <Area
            type="monotone"
            dataKey="avgMs"
            name="Avg"
            stroke="var(--chart-2)"
            strokeWidth={2}
            fill="url(#pw-avg-fill)"
            connectNulls={connectNulls}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey={secondary}
            name={secondary === 'p95Ms' ? 'P95' : 'Max'}
            stroke="var(--chart-1)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            dot={false}
            connectNulls={connectNulls}
            isAnimationActive={false}
          />
          {hasFailures && (
            <Scatter
              dataKey="failureMarker"
              name="Failures"
              fill="var(--status-down)"
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
