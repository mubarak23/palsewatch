import { type IncidentEventDto, IncidentEventType } from '@pulsewatch/shared';
import {
  BellRing,
  BellOff,
  CircleCheck,
  CircleX,
  HeartPulse,
  type LucideIcon,
  ShieldAlert,
  Siren,
} from 'lucide-react';
import { formatDateTime } from '@/lib/date';
import { formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';

type Tone = 'down' | 'pending' | 'up' | 'muted';

export const INCIDENT_EVENT_META: Record<
  IncidentEventType,
  { label: string; icon: LucideIcon; tone: Tone }
> = {
  [IncidentEventType.CHECK_FAILED]: { label: 'Check failed', icon: CircleX, tone: 'down' },
  [IncidentEventType.FAILURE_CONFIRMED]: {
    label: 'Failure confirmed',
    icon: ShieldAlert,
    tone: 'down',
  },
  [IncidentEventType.INCIDENT_OPENED]: { label: 'Incident opened', icon: Siren, tone: 'down' },
  [IncidentEventType.ALERT_DISPATCHED]: { label: 'Alert sent', icon: BellRing, tone: 'muted' },
  [IncidentEventType.ALERT_FAILED]: { label: 'Alert failed', icon: BellOff, tone: 'pending' },
  [IncidentEventType.SERVICE_RECOVERED]: {
    label: 'Service recovered',
    icon: HeartPulse,
    tone: 'up',
  },
  [IncidentEventType.INCIDENT_RESOLVED]: {
    label: 'Incident resolved',
    icon: CircleCheck,
    tone: 'up',
  },
};

const TONE_CLASS: Record<Tone, string> = {
  down: 'bg-status-down/10 text-status-down ring-status-down/30',
  pending: 'bg-status-pending/10 text-status-pending ring-status-pending/30',
  up: 'bg-status-up/10 text-status-up ring-status-up/30',
  muted: 'bg-muted text-muted-foreground ring-border',
};

/** Vertical timeline, rendered in ascending time order regardless of input order. */
export function IncidentTimeline({ events }: { events: IncidentEventDto[] }) {
  const sorted = [...events].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  if (sorted.length === 0) {
    return <p className="text-sm text-muted-foreground">No events recorded yet.</p>;
  }

  return (
    <ol className="relative space-y-6" aria-label="Incident timeline">
      {sorted.map((event, i) => {
        const meta = INCIDENT_EVENT_META[event.eventType];
        const Icon = meta.icon;
        const isLast = i === sorted.length - 1;
        return (
          <li key={event.id} className="relative flex gap-4">
            {!isLast && (
              <span
                className="absolute top-9 bottom-[-1.5rem] left-[1.0625rem] w-px bg-border"
                aria-hidden
              />
            )}
            <span
              className={cn(
                'relative flex size-9 shrink-0 items-center justify-center rounded-full ring-1',
                TONE_CLASS[meta.tone],
              )}
            >
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-col gap-x-3 sm:flex-row sm:items-baseline sm:justify-between">
                <p className="text-sm font-medium" data-testid="timeline-label">
                  {meta.label}
                </p>
                <time
                  dateTime={event.createdAt}
                  title={formatDateTime(event.createdAt)}
                  className="shrink-0 text-xs text-muted-foreground"
                >
                  {formatRelative(event.createdAt)} · {formatDateTime(event.createdAt)}
                </time>
              </div>
              {event.message && (
                <p className="mt-0.5 text-sm break-words text-muted-foreground">{event.message}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
