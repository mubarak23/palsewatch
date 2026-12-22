'use client';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatDay } from '@/lib/date';
import { formatUptime } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface UptimeDay {
  date: string; // YYYY-MM-DD
  uptimePercentage: number | null;
  checks?: number;
}

export type UptimeTone = 'up' | 'degraded' | 'down' | 'none';

/** Green ≥ 99.9%, yellow ≥ 95%, red below, gray for no data. */
export function uptimeTone(pct: number | null): UptimeTone {
  if (pct === null) return 'none';
  if (pct >= 99.9) return 'up';
  if (pct >= 95) return 'degraded';
  return 'down';
}

const TONE_CLASS: Record<UptimeTone, string> = {
  up: 'bg-status-up',
  degraded: 'bg-status-pending',
  down: 'bg-status-down',
  none: 'bg-muted',
};

/** One bar per UTC day (typically 90), oldest on the left, each with a tooltip. */
export function UptimeBar({ days, className }: { days: UptimeDay[]; className?: string }) {
  const first = days[0];
  const last = days[days.length - 1];

  return (
    <div className={cn('space-y-1.5', className)}>
      <div
        className="flex h-8 items-stretch gap-px sm:gap-0.5"
        role="list"
        aria-label={`Daily uptime, last ${days.length} days`}
      >
        {days.map((day) => {
          const tone = uptimeTone(day.uptimePercentage);
          const label = `${formatDay(day.date)} (UTC): ${
            day.uptimePercentage === null
              ? 'No data'
              : `${formatUptime(day.uptimePercentage)} uptime`
          }`;
          return (
            <Tooltip key={day.date}>
              <TooltipTrigger asChild>
                <span
                  role="listitem"
                  tabIndex={0}
                  aria-label={label}
                  data-tone={tone}
                  className={cn(
                    'min-w-0 flex-1 rounded-[2px] outline-none transition-opacity hover:opacity-70 focus-visible:ring-2 focus-visible:ring-ring',
                    TONE_CLASS[tone],
                  )}
                />
              </TooltipTrigger>
              <TooltipContent>
                <p className="font-medium">{formatDay(day.date)} (UTC)</p>
                <p>
                  {day.uptimePercentage === null
                    ? 'No data'
                    : `${formatUptime(day.uptimePercentage)} uptime`}
                  {day.checks !== undefined && day.checks > 0 && ` · ${day.checks} checks`}
                </p>
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      {first && last && (
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{days.length} days ago</span>
          <span>Today</span>
        </div>
      )}
    </div>
  );
}
