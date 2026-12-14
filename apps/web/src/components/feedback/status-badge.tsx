import {
  CheckResult,
  DeliveryStatus,
  IncidentSeverity,
  IncidentStatus,
  MonitorStatus,
} from '@pulsewatch/shared';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

type Tone = 'up' | 'down' | 'paused' | 'pending';

export type BadgeStatus =
  MonitorStatus | CheckResult | IncidentStatus | IncidentSeverity | DeliveryStatus;

const CONFIG: Record<BadgeStatus, { label: string; tone: Tone; pulse?: boolean }> = {
  [MonitorStatus.UP]: { label: 'Up', tone: 'up' },
  [MonitorStatus.DOWN]: { label: 'Down', tone: 'down' },
  [MonitorStatus.PAUSED]: { label: 'Paused', tone: 'paused' },
  [MonitorStatus.PENDING]: { label: 'Pending', tone: 'pending', pulse: true },
  [CheckResult.SUCCESS]: { label: 'Success', tone: 'up' },
  [CheckResult.FAILURE]: { label: 'Failure', tone: 'down' },
  [IncidentStatus.OPEN]: { label: 'Open', tone: 'down' },
  [IncidentStatus.RESOLVED]: { label: 'Resolved', tone: 'up' },
  [IncidentSeverity.MINOR]: { label: 'Minor', tone: 'pending' },
  [IncidentSeverity.MAJOR]: { label: 'Major', tone: 'down' },
  [DeliveryStatus.SENT]: { label: 'Sent', tone: 'up' },
  [DeliveryStatus.FAILED]: { label: 'Failed', tone: 'down' },
  // DeliveryStatus.PENDING shares the 'PENDING' key with MonitorStatus.PENDING.
};

const TONE_CLASSES: Record<Tone, { badge: string; dot: string }> = {
  up: { badge: 'border-status-up/30 bg-status-up/10 text-status-up', dot: 'bg-status-up' },
  down: {
    badge: 'border-status-down/30 bg-status-down/10 text-status-down',
    dot: 'bg-status-down',
  },
  paused: {
    badge: 'border-status-paused/30 bg-status-paused/10 text-status-paused',
    dot: 'bg-status-paused',
  },
  pending: {
    badge: 'border-status-pending/30 bg-status-pending/10 text-status-pending',
    dot: 'bg-status-pending',
  },
};

/**
 * Colored status pill. Monitor: UP green, DOWN red, PAUSED gray, PENDING amber with a pulse.
 * Also covers check results, incident status/severity and delivery status.
 */
export function StatusBadge({ status, className }: { status: BadgeStatus; className?: string }) {
  const { label, tone, pulse } = CONFIG[status];
  const classes = TONE_CLASSES[tone];

  return (
    <Badge variant="outline" className={cn('gap-1.5', classes.badge, className)}>
      <span className="relative flex size-1.5" aria-hidden>
        {pulse && (
          <span
            className={cn(
              'absolute inline-flex size-full animate-ping rounded-full opacity-75',
              classes.dot,
            )}
          />
        )}
        <span className={cn('relative inline-flex size-1.5 rounded-full', classes.dot)} />
      </span>
      {label}
    </Badge>
  );
}
