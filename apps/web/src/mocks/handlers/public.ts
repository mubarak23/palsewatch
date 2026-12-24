import {
  IncidentStatus,
  MonitorStatus,
  type OverallStatus,
  type PublicIncidentDto,
  type PublicStatusDto,
} from '@pulsewatch/shared';
import { http, HttpResponse } from 'msw';
import { db } from '../db';
import { DAY, type IncidentRecord } from '../fixtures';
import { api, inWindow, networkDelay, notFound, uptimeOf } from '../utils';

/** Public incident shape: never exposes ids, URLs, or causes. */
function toPublicIncident(i: IncidentRecord): PublicIncidentDto {
  return {
    title: i.title,
    status: i.status,
    severity: i.severity,
    startedAt: i.startedAt,
    resolvedAt: i.resolvedAt,
    durationSeconds: i.durationSeconds,
  };
}

export const publicHandlers = [
  http.get(api('/public/status/:slug'), async ({ params }) => {
    await networkDelay();
    const { workspace, monitors, checks, incidents } = db.current;
    if (params.slug !== workspace.slug || !workspace.statusPageEnabled) {
      return notFound('Status page');
    }

    const now = Date.now();
    const today = new Date(now);
    today.setUTCHours(0, 0, 0, 0);
    const visible = monitors.filter((m) => m.showOnStatusPage);

    const publicMonitors = visible.map((m) => {
      const list = checks.get(m.id) ?? [];
      const daily = Array.from({ length: 90 }, (_, i) => {
        const dayStart = today.getTime() - (89 - i) * DAY;
        return {
          date: new Date(dayStart).toISOString().slice(0, 10),
          uptimePercentage: uptimeOf(inWindow(list, dayStart, dayStart + DAY - 1)),
        };
      });
      return {
        name: m.name,
        status: m.status,
        uptime90d: uptimeOf(inWindow(list, now - 90 * DAY)),
        daily,
      };
    });

    // Same rule as the API: paused monitors don't count.
    const active = visible.filter((m) => m.status !== MonitorStatus.PAUSED);
    const down = active.filter((m) => m.status === MonitorStatus.DOWN).length;
    const overallStatus: OverallStatus =
      down === 0 ? 'OPERATIONAL' : down === active.length ? 'OUTAGE' : 'DEGRADED';

    const visibleIds = new Set(visible.map((m) => m.id));
    const own = incidents.filter((i) => visibleIds.has(i.monitorId));

    const body: PublicStatusDto = {
      workspace: { name: workspace.name },
      overallStatus,
      monitors: publicMonitors,
      activeIncidents: own.filter((i) => i.status === IncidentStatus.OPEN).map(toPublicIncident),
      recentIncidents: own
        .filter(
          (i) =>
            i.status === IncidentStatus.RESOLVED &&
            i.resolvedAt !== null &&
            Date.parse(i.resolvedAt) >= now - 14 * DAY,
        )
        .map(toPublicIncident),
    };
    return HttpResponse.json(body);
  }),
];
