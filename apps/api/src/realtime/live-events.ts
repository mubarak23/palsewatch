import { type CheckResult, type MonitorStatus, SseEvent } from '@pulsewatch/shared';
import type { IncidentTransition, StatusChange } from '../monitoring/incident-engine.service';
import type { PublishedEvent } from './event-publisher.service';

export interface RecordedCheck {
  monitorId: string;
  result: CheckResult;
  httpStatus: number | null;
  responseTimeMs: number;
  checkedAt: Date;
  /** The monitor's status after this check. */
  status: MonitorStatus;
  statusChange: StatusChange | null;
  transition: IncidentTransition | null;
}

/**
 * Live events for one recorded check, in the order clients should apply them:
 * the check itself, then the status change, then the incident transition.
 */
export function checkEvents(c: RecordedCheck): PublishedEvent[] {
  const events: PublishedEvent[] = [
    {
      event: SseEvent.MONITOR_CHECKED,
      data: {
        monitorId: c.monitorId,
        result: c.result,
        httpStatus: c.httpStatus,
        responseTimeMs: c.responseTimeMs,
        checkedAt: c.checkedAt.toISOString(),
        status: c.status,
      },
    },
  ];
  if (c.statusChange) {
    events.push({
      event: SseEvent.MONITOR_STATUS_CHANGED,
      data: { monitorId: c.monitorId, from: c.statusChange.from, to: c.statusChange.to },
    });
  }
  if (c.transition) events.push(transitionEvent(c.monitorId, c.transition));
  return events;
}

export function transitionEvent(monitorId: string, t: IncidentTransition): PublishedEvent {
  return t.type === 'OPENED'
    ? {
        event: SseEvent.INCIDENT_OPENED,
        data: { incidentId: t.incidentId, monitorId, title: t.title },
      }
    : {
        event: SseEvent.INCIDENT_RESOLVED,
        data: { incidentId: t.incidentId, monitorId, durationSeconds: t.durationSeconds ?? 0 },
      };
}
