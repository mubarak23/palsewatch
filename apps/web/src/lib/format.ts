import { formatDistanceToNowStrict } from 'date-fns';

const EMPTY = '—';

/** 142 → "142 ms", 1840 → "1.84 s". */
export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return EMPTY;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/** 99.983 → "99.98%", null → "—". */
export function formatUptime(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return EMPTY;
  return `${pct.toFixed(2)}%`;
}

/** 8040 → "2h 14m", 45 → "45s", 90061 → "1d 1h". */
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || totalSeconds < 0) return EMPTY;
  const s = Math.floor(totalSeconds);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${seconds}s`;
}

/** Monitor check interval: 30 → "30s", 60 → "1m", 3600 → "1h". */
export function formatInterval(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${Math.round(seconds / 3600)}h`;
}

/** "3 minutes ago". */
export function formatRelative(date: string | Date | null | undefined): string {
  if (!date) return EMPTY;
  return formatDistanceToNowStrict(new Date(date), { addSuffix: true });
}
