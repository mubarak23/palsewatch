import type { CheckResult, MonitorStatus } from './enums';

/** SSE event names sent on `GET /api/events/stream`. */
export const SseEvent = {
  MONITOR_CHECKED: 'monitor.checked',
  MONITOR_STATUS_CHANGED: 'monitor.status_changed',
  INCIDENT_OPENED: 'incident.opened',
  INCIDENT_RESOLVED: 'incident.resolved',
} as const;

export type SseEventName = (typeof SseEvent)[keyof typeof SseEvent];

/**
 * Sent by the API itself (not published by the worker) right before it closes a stream
 * because the session cookie expired. The client stops reconnecting.
 */
export const SSE_SESSION_EXPIRED = 'session.expired';

export const isSseEventName = (name: unknown): name is SseEventName =>
  Object.values(SseEvent).includes(name as SseEventName);

export interface SseEventPayloads {
  'monitor.checked': {
    monitorId: string;
    result: CheckResult;
    httpStatus: number | null;
    responseTimeMs: number;
    checkedAt: string;
    status: MonitorStatus;
  };
  'monitor.status_changed': { monitorId: string; from: MonitorStatus; to: MonitorStatus };
  'incident.opened': { incidentId: string; monitorId: string; title: string };
  'incident.resolved': { incidentId: string; monitorId: string; durationSeconds: number };
}

export interface SseMessage<E extends SseEventName = SseEventName> {
  event: E;
  data: SseEventPayloads[E];
}

/** Redis pub/sub channel the worker publishes to, per workspace. */
export const eventsChannel = (workspaceId: string): string => `pw:events:${workspaceId}`;
