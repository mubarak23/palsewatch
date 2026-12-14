import {
  type DashboardOverviewDto,
  type DailyUptime,
  type MetricsRange,
  type MonitorDto,
  type MonitorMetricsDto,
  MonitorStatus,
  type MonitorUptimeDto,
  type Paginated,
} from '@pulsewatch/shared';
import { bypass, http, HttpResponse } from 'msw';
import { DAY } from '../fixtures';
import {
  api,
  average,
  dataPrelude,
  errorResponse,
  notFound,
  paginate,
  parsePagination,
  parseRange,
} from '../utils';

/**
 * `NEXT_PUBLIC_API_MOCKING=partial`: stand-ins for endpoints the API doesn't serve yet.
 * Everything not listed here (auth, workspace, monitor CRUD) goes to the real API.
 *
 * Nothing here invents monitor data: the dashboard overview is computed from the real
 * monitors, and per-monitor checks/metrics/incidents are empty until their phase ships:
 *   Phase 3: check-now, checks          Phase 4: metrics, uptime, dashboard
 *   Phase 5: incidents                  (alerts and the public status page stay fully mocked)
 */

export const NOT_AVAILABLE_YET =
  'Manual checks are not available yet (monitoring engine ships in Phase 3)';

const METRICS_RANGES: MetricsRange[] = ['1h', '24h', '7d', '30d'];

const emptyPage = (url: URL): Paginated<never> => {
  const { page, limit } = parsePagination(url);
  return paginate([], page, limit);
};

/** Every monitor of the current user, read from the real API (page by page, 100 at a time). */
async function fetchAllMonitors(request: Request): Promise<MonitorDto[] | Response> {
  const all: MonitorDto[] = [];
  for (let page = 1; ; page++) {
    const url = new URL(`/api/monitors?limit=100&page=${page}`, request.url);
    const res = await fetch(
      bypass(new Request(url, { credentials: 'include', headers: { Accept: 'application/json' } })),
    );
    if (!res.ok) return res; // e.g. 401 → the app redirects to /login
    const body = (await res.json()) as Paginated<MonitorDto>;
    all.push(...body.data);
    if (page >= body.meta.totalPages) return all;
  }
}

/** Mean rounded to 2 decimals (uptime percentages), or null. */
function mean2(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
}

/**
 * Dashboard overview computed from the real monitor list. Approximation until Phase 4:
 * every range uses the monitors' 24h uptime and latest response time.
 */
export function overviewFromMonitors(monitors: MonitorDto[]): DashboardOverviewDto {
  const count = (s: MonitorStatus) => monitors.filter((m) => m.status === s).length;
  const present = <T>(v: T | null): v is T => v !== null;
  return {
    totalMonitors: monitors.length,
    upMonitors: count(MonitorStatus.UP),
    downMonitors: count(MonitorStatus.DOWN),
    pausedMonitors: count(MonitorStatus.PAUSED),
    uptimePercentage: mean2(monitors.map((m) => m.uptimePercentage).filter(present)),
    openIncidents: monitors.filter((m) => m.openIncidentId).length,
    avgResponseTimeMs: average(monitors.map((m) => m.responseTimeMs).filter(present)),
  };
}

function emptyDaily(days = 90): DailyUptime[] {
  const today = Date.now();
  return Array.from({ length: days }, (_, i) => ({
    date: new Date(today - (days - 1 - i) * DAY).toISOString().slice(0, 10),
    uptimePercentage: null,
    checks: 0,
  }));
}

export const pendingHandlers = [
  // ---------- Phase 3: checks ----------
  http.post(api('/monitors/:id/check-now'), () => errorResponse(501, NOT_AVAILABLE_YET)),

  http.get(api('/monitors/:id/checks'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    return response ?? HttpResponse.json(emptyPage(new URL(request.url)));
  }),

  http.get(api('/monitors/:id/checks/:checkId'), () => notFound('Check')),

  // ---------- Phase 4: metrics and dashboard ----------
  http.get(api('/monitors/:id/metrics'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const range = parseRange(new URL(request.url).searchParams.get('range'), METRICS_RANGES, '24h');
    const body: MonitorMetricsDto = {
      range,
      avgMs: null,
      minMs: null,
      maxMs: null,
      p95Ms: null,
      totalChecks: 0,
      failedChecks: 0,
      uptimePercentage: null,
      series: [],
    };
    return HttpResponse.json(body);
  }),

  http.get(api('/monitors/:id/uptime'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const body: MonitorUptimeDto = {
      last24h: null,
      last7d: null,
      last30d: null,
      daily: emptyDaily(),
    };
    return HttpResponse.json(body);
  }),

  http.get(api('/dashboard/overview'), async ({ request }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;

    const result = empty ? [] : await fetchAllMonitors(request);
    if (result instanceof Response) return result;
    return HttpResponse.json(overviewFromMonitors(result));
  }),

  http.get(api('/dashboard/response-times'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    return response ?? HttpResponse.json({ series: [] });
  }),

  http.get(api('/dashboard/recent-incidents'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    return response ?? HttpResponse.json([]);
  }),

  http.get(api('/dashboard/latest-checks'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    return response ?? HttpResponse.json([]);
  }),

  // ---------- Phase 5: incidents ----------
  http.get(api('/incidents'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    return response ?? HttpResponse.json(emptyPage(new URL(request.url)));
  }),

  http.get(api('/incidents/:id'), () => notFound('Incident')),
  http.get(api('/incidents/:id/events'), () => notFound('Incident')),
];
