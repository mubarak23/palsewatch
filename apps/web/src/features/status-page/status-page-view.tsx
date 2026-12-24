import {
  IncidentStatus,
  type OverallStatus,
  type PublicIncidentDto,
  type PublicStatusDto,
} from '@pulsewatch/shared';
import { Activity, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { ComponentType } from 'react';
import { UptimeBar } from '@/components/charts/uptime-bar';
import { StatusBadge } from '@/components/feedback/status-badge';
import { formatDuration, formatUptime } from '@/lib/format';
import { cn } from '@/lib/utils';

const BANNER: Record<
  OverallStatus,
  { label: string; className: string; Icon: ComponentType<{ className?: string }> }
> = {
  OPERATIONAL: {
    label: 'All systems operational',
    className: 'border-status-up/40 bg-status-up/10 text-status-up',
    Icon: CheckCircle2,
  },
  DEGRADED: {
    label: 'Partial outage',
    className: 'border-status-pending/40 bg-status-pending/10 text-status-pending',
    Icon: AlertTriangle,
  },
  OUTAGE: {
    label: 'Major outage',
    className: 'border-status-down/40 bg-status-down/10 text-status-down',
    Icon: XCircle,
  },
};

/**
 * Times are shown in UTC: the page is rendered on the server and cached for every visitor,
 * so the server's time zone would be wrong for most of them.
 */
const UTC_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});
export const formatUtc = (iso: string) => `${UTC_FORMAT.format(new Date(iso))} UTC`;

function IncidentItem({ incident, now }: { incident: PublicIncidentDto; now: number }) {
  const open = incident.status === IncidentStatus.OPEN;
  const duration = open
    ? Math.max(0, Math.floor((now - Date.parse(incident.startedAt)) / 1000))
    : incident.durationSeconds;

  return (
    <li className={cn('rounded-lg border p-4', open && 'border-status-down/40 bg-status-down/5')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium">{incident.title}</p>
        <div className="flex gap-1.5">
          <StatusBadge status={incident.severity} />
          <StatusBadge status={incident.status} />
        </div>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {open ? (
          <>
            Started {formatUtc(incident.startedAt)} · ongoing for {formatDuration(duration)}
          </>
        ) : (
          <>
            {formatUtc(incident.startedAt)}
            {incident.resolvedAt && <> → {formatUtc(incident.resolvedAt)}</>} · lasted{' '}
            {formatDuration(duration)}
          </>
        )}
      </p>
    </li>
  );
}

/** The public status page body (spec §10.4). Rendered on the server; no dashboard chrome. */
export function StatusPageView({
  data,
  now = Date.now(),
}: {
  data: PublicStatusDto;
  now?: number;
}) {
  const banner = BANNER[data.overallStatus];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:py-12">
      <header className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Activity className="size-4" aria-hidden />
        </span>
        <h1 className="min-w-0 truncate text-xl font-semibold">{data.workspace.name}</h1>
      </header>

      <div
        role="status"
        className={cn(
          'flex items-center gap-3 rounded-lg border px-4 py-5 text-lg font-medium',
          banner.className,
        )}
      >
        <banner.Icon className="size-6 shrink-0" aria-hidden />
        {banner.label}
      </div>

      {data.activeIncidents.length > 0 && (
        <section aria-labelledby="active-incidents" className="space-y-3">
          <h2 id="active-incidents" className="text-base font-semibold">
            Active incidents
          </h2>
          <ul className="space-y-3">
            {data.activeIncidents.map((incident, i) => (
              <IncidentItem key={`${incident.startedAt}-${i}`} incident={incident} now={now} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="services" className="space-y-3">
        <h2 id="services" className="text-base font-semibold">
          Services
        </h2>
        {data.monitors.length === 0 ? (
          <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            No services are listed on this status page yet.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {data.monitors.map((monitor, i) => (
              <li key={`${monitor.name}-${i}`} className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <h3 className="min-w-0 truncate font-medium">{monitor.name}</h3>
                    <StatusBadge status={monitor.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground tabular-nums">
                      {formatUptime(monitor.uptime90d)}
                    </span>{' '}
                    uptime
                  </p>
                </div>
                <UptimeBar days={monitor.daily} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="incident-history" className="space-y-3">
        <h2 id="incident-history" className="text-base font-semibold">
          Past incidents <span className="font-normal text-muted-foreground">(last 14 days)</span>
        </h2>
        {data.recentIncidents.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No incidents in the last 14 days.
          </p>
        ) : (
          <ul className="space-y-3">
            {data.recentIncidents.map((incident, i) => (
              <IncidentItem key={`${incident.startedAt}-${i}`} incident={incident} now={now} />
            ))}
          </ul>
        )}
      </section>

      <footer className="mt-auto text-center text-xs text-muted-foreground">
        Powered by PulseWatch · Updated every 30 seconds
      </footer>
    </main>
  );
}
