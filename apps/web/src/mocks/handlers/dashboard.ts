import {
  type CheckResult,
  type DashboardOverviewDto,
  type DashboardRange,
  type DashboardResponseTimesDto,
  IncidentStatus,
  type LatestCheckDto,
  MonitorStatus,
} from '@pulsewatch/shared';
import { http, HttpResponse } from 'msw';
import { db } from '../db';
import { toIncidentItem } from '../serializers';
import {
  api,
  average,
  BUCKET_MS,
  bucketize,
  dataPrelude,
  inWindow,
  percentile,
  RANGE_MS,
  parseRange,
  uptimeOf,
} from '../utils';

const DASHBOARD_RANGES: DashboardRange[] = ['24h', '7d', '30d'];

function allChecks() {
  return [...db.current.checks.values()].flat();
}

function readLimit(request: Request, fallback: number) {
  const n = Number.parseInt(new URL(request.url).searchParams.get('limit') ?? '', 10);
  return Number.isNaN(n) ? fallback : Math.min(Math.max(n, 1), 50);
}

export const dashboardHandlers = [
  http.get(api('/dashboard/overview'), async ({ request }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;

    const range = parseRange(
      new URL(request.url).searchParams.get('range'),
      DASHBOARD_RANGES,
      '24h',
    );
    const monitors = empty ? [] : db.current.monitors;
    const checks = empty ? [] : inWindow(allChecks(), Date.now() - RANGE_MS[range]);
    const count = (s: MonitorStatus) => monitors.filter((m) => m.status === s).length;

    const body: DashboardOverviewDto = {
      totalMonitors: monitors.length,
      upMonitors: count(MonitorStatus.UP),
      downMonitors: count(MonitorStatus.DOWN),
      pausedMonitors: count(MonitorStatus.PAUSED),
      uptimePercentage: uptimeOf(checks),
      openIncidents: empty
        ? 0
        : db.current.incidents.filter((i) => i.status === IncidentStatus.OPEN).length,
      avgResponseTimeMs: average(checks.map((c) => c.responseTimeMs)),
    };
    return HttpResponse.json(body);
  }),

  http.get(api('/dashboard/response-times'), async ({ request }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;

    const range = parseRange(
      new URL(request.url).searchParams.get('range'),
      DASHBOARD_RANGES,
      '24h',
    );
    const from = Date.now() - RANGE_MS[range];
    const checks = empty ? [] : inWindow(allChecks(), from);

    const body: DashboardResponseTimesDto = {
      series: bucketize(checks, from, BUCKET_MS[range]).map(([t, group]) => {
        const ms = group.map((c) => c.responseTimeMs);
        return { t: new Date(t).toISOString(), avgMs: average(ms), p95Ms: percentile(ms, 0.95) };
      }),
    };
    return HttpResponse.json(body);
  }),

  http.get(api('/dashboard/recent-incidents'), async ({ request }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    const limit = readLimit(request, 5);
    const list = empty
      ? []
      : [...db.current.incidents]
          .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
          .slice(0, limit)
          .map(toIncidentItem);
    return HttpResponse.json(list);
  }),

  http.get(api('/dashboard/latest-checks'), async ({ request }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    const limit = readLimit(request, 10);
    if (empty) return HttpResponse.json([]);

    const names = new Map(db.current.monitors.map((m) => [m.id, m.name]));
    const latest: LatestCheckDto[] = allChecks()
      .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
      .slice(0, limit)
      .map((c) => ({
        id: c.id,
        monitorId: c.monitorId,
        monitorName: names.get(c.monitorId) ?? 'Deleted monitor',
        result: c.result as CheckResult,
        httpStatus: c.httpStatus,
        responseTimeMs: c.responseTimeMs,
        checkedAt: c.checkedAt,
      }));
    return HttpResponse.json(latest);
  }),
];
