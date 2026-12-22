import { format } from 'date-fns';

export type ChartRange = '1h' | '24h' | '7d' | '30d';

/** "Dec 13, 2026, 14:30:05": absolute timestamps for tooltips and detail views. */
export function formatDateTime(date: string | Date): string {
  return format(new Date(date), 'MMM d, yyyy, HH:mm:ss');
}

/** "Dec 13, 2026" */
export function formatDate(date: string | Date): string {
  return format(new Date(date), 'MMM d, yyyy');
}

/**
 * "Dec 1, 2026" for a calendar day (`YYYY-MM-DD`, e.g. a UTC day from the API). Parsed as a
 * local date: `new Date('2026-12-01')` is UTC midnight, which shows as Nov 30 west of UTC.
 */
export function formatDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return format(new Date(y!, m! - 1, d!), 'MMM d, yyyy');
}

/** Axis tick label sized to the chart range. */
export function formatChartTick(date: string | Date, range: ChartRange): string {
  const d = new Date(date);
  if (range === '1h' || range === '24h') return format(d, 'HH:mm');
  if (range === '7d') return format(d, 'EEE HH:mm');
  return format(d, 'MMM d');
}

/** Tooltip heading for a chart bucket. */
export function formatChartTooltip(date: string | Date): string {
  return format(new Date(date), 'MMM d, HH:mm');
}
