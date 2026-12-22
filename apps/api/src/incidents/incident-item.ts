import type { IncidentListItemDto } from '@pulsewatch/shared';
import type { Incident, Monitor } from '../database/entities';

/** Incident list item (spec §6.4); also used by the dashboard's recent incidents. */
export type IncidentWithMonitor = Incident & { monitor: Pick<Monitor, 'id' | 'name' | 'url'> };

export function toIncidentItem(i: IncidentWithMonitor): IncidentListItemDto {
  return {
    id: i.id,
    title: i.title,
    status: i.status,
    severity: i.severity,
    cause: i.cause,
    startedAt: i.startedAt.toISOString(),
    resolvedAt: i.resolvedAt?.toISOString() ?? null,
    durationSeconds: i.durationSeconds,
    monitor: { id: i.monitor.id, name: i.monitor.name, url: i.monitor.url },
  };
}
