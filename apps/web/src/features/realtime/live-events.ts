import {
  type MonitorDto,
  MonitorStatus,
  type Paginated,
  SseEvent,
  type SseEventName,
  type SseEventPayloads,
} from '@pulsewatch/shared';
import type { QueryClient } from '@tanstack/react-query';
import { qk } from '@/lib/query-keys';
import { monitorsApi } from '@/features/monitors/api';

export interface Notifier {
  error: (message: string) => void;
  success: (message: string) => void;
}

type Patch = Partial<MonitorDto>;

/**
 * Patches one monitor in its detail cache and in the cached list pages that contain it.
 *
 * Writing to a query with setQueryData marks it fresh again (it clears `isInvalidated` and
 * resets `dataUpdatedAt`). So a query that is waiting for a refetch is left alone: it gets
 * the new state from the server when it refetches. Patching it would cancel that refetch.
 * Example: creating a monitor invalidates the lists. The new monitor's first check event then
 * arrived while the user was on its details page, re-freshened the old list, and /monitors
 * showed the list without the new monitor until a reload. Pages without the monitor are
 * skipped too: returning `undefined` from the updater leaves them as they are.
 */
function patchMonitor(
  queryClient: QueryClient,
  id: string,
  patch: (m: MonitorDto) => Patch | null,
): void {
  const pending = (queryKey: readonly unknown[]) =>
    queryClient.getQueryState(queryKey)?.isInvalidated ?? false;
  const apply = (m: MonitorDto): MonitorDto => {
    const p = patch(m);
    return p ? { ...m, ...p } : m;
  };

  const detailKey = qk.monitors.detail(id);
  if (!pending(detailKey)) {
    queryClient.setQueryData<MonitorDto>(detailKey, (old) => (old ? apply(old) : undefined));
  }

  for (const [listKey, old] of queryClient.getQueriesData<Paginated<MonitorDto>>({
    queryKey: qk.monitors.lists,
  })) {
    if (!old?.data.some((m) => m.id === id) || pending(listKey)) continue;
    queryClient.setQueryData<Paginated<MonitorDto>>(listKey, {
      ...old,
      data: old.data.map((m) => (m.id === id ? apply(m) : m)),
    });
  }
}

function cachedMonitorName(queryClient: QueryClient, id: string): string | undefined {
  const detail = queryClient.getQueryData<MonitorDto>(qk.monitors.detail(id));
  if (detail) return detail.name;
  for (const [, page] of queryClient.getQueriesData<Paginated<MonitorDto>>({
    queryKey: qk.monitors.lists,
  })) {
    const hit = page?.data.find((m) => m.id === id);
    if (hit) return hit.name;
  }
  return undefined;
}

async function monitorName(queryClient: QueryClient, id: string): Promise<string> {
  const cached = cachedMonitorName(queryClient, id);
  if (cached) return cached;
  try {
    const monitor = await queryClient.fetchQuery({
      queryKey: qk.monitors.detail(id),
      queryFn: () => monitorsApi.get(id),
    });
    return monitor.name;
  } catch {
    return 'A monitor';
  }
}

const invalidate = (queryClient: QueryClient, queryKey: readonly unknown[]) =>
  queryClient.invalidateQueries({ queryKey });

/**
 * Applies one live event to the TanStack Query cache (spec §10.3). Only active queries
 * refetch on invalidation, so events for pages nobody is looking at cost nothing.
 */
export async function applyLiveEvent<E extends SseEventName>(
  queryClient: QueryClient,
  event: E,
  data: SseEventPayloads[E],
  notify: Notifier,
): Promise<void> {
  switch (event) {
    case SseEvent.MONITOR_CHECKED: {
      const d = data as SseEventPayloads['monitor.checked'];
      // Never move a monitor backwards: an older result can arrive after a newer refetch.
      patchMonitor(queryClient, d.monitorId, (m) =>
        m.lastCheckedAt && m.lastCheckedAt > d.checkedAt
          ? null
          : {
              status: d.status,
              responseTimeMs: d.responseTimeMs,
              httpStatus: d.httpStatus,
              lastCheckedAt: d.checkedAt,
            },
      );
      await Promise.all([
        invalidate(queryClient, ['monitors', d.monitorId, 'checks']),
        invalidate(queryClient, ['monitors', d.monitorId, 'metrics']),
        invalidate(queryClient, qk.dashboard.latestChecks),
      ]);
      return;
    }

    case SseEvent.MONITOR_STATUS_CHANGED: {
      const d = data as SseEventPayloads['monitor.status_changed'];
      patchMonitor(queryClient, d.monitorId, () => ({ status: d.to }));
      if (d.to === MonitorStatus.DOWN) {
        notify.error(`${await monitorName(queryClient, d.monitorId)} is DOWN`);
      } else if (d.to === MonitorStatus.UP && d.from === MonitorStatus.DOWN) {
        notify.success(`${await monitorName(queryClient, d.monitorId)} recovered`);
      }
      await Promise.all([
        invalidate(queryClient, ['dashboard', 'overview']),
        invalidate(queryClient, ['monitors', d.monitorId, 'uptime']),
      ]);
      return;
    }

    case SseEvent.INCIDENT_OPENED:
    case SseEvent.INCIDENT_RESOLVED: {
      const d = data as SseEventPayloads['incident.opened' | 'incident.resolved'];
      await Promise.all([
        invalidate(queryClient, qk.incidents.all),
        invalidate(queryClient, qk.dashboard.recentIncidents),
        invalidate(queryClient, ['dashboard', 'overview']),
        // The details page's "incident open" banner reads openIncidentId.
        invalidate(queryClient, qk.monitors.detail(d.monitorId)),
      ]);
      return;
    }
  }
}

/** After a reconnect, events may have been missed: refetch whatever is on screen. */
export function resyncAfterGap(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([
    invalidate(queryClient, qk.monitors.all),
    invalidate(queryClient, qk.dashboard.all),
    invalidate(queryClient, qk.incidents.all),
  ]);
}
