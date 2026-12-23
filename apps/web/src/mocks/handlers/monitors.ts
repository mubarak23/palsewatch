import {
  CheckResult,
  createMonitorSchema,
  type MetricsRange,
  methodHasBody,
  type MonitorDto,
  type MonitorMetricsDto,
  MonitorStatus,
  type MonitorUptimeDto,
  updateMonitorSchema,
} from '@pulsewatch/shared';
import { http, HttpResponse } from 'msw';
import { db } from '../db';
import { DAY, type MonitorRecord } from '../fixtures';
import { isBlockedTarget, toMonitorDto } from '../serializers';
import {
  api,
  average,
  BUCKET_MS,
  bucketize,
  dataPrelude,
  errorResponse,
  inWindow,
  notFound,
  paginate,
  parsePagination,
  parseRange,
  percentile,
  RANGE_MS,
  readJson,
  toCheckDto,
  uptimeOf,
  validationError,
} from '../utils';

const STATUS_ORDER: Record<MonitorStatus, number> = {
  [MonitorStatus.DOWN]: 0,
  [MonitorStatus.PENDING]: 1,
  [MonitorStatus.UP]: 2,
  [MonitorStatus.PAUSED]: 3,
};

type SortKey = 'name' | 'status' | 'lastCheckedAt' | 'responseTimeMs' | 'uptime24h';

function sortValue(m: MonitorDto, key: SortKey): string | number | null {
  switch (key) {
    case 'name':
      return m.name.toLowerCase();
    case 'status':
      return STATUS_ORDER[m.status];
    case 'lastCheckedAt':
      return m.lastCheckedAt;
    case 'responseTimeMs':
      return m.responseTimeMs;
    case 'uptime24h':
      return m.uptimePercentage;
  }
}

/** Sort with nulls always last, then by name for stability. */
function sortMonitors(list: MonitorDto[], sort: string | null): MonitorDto[] {
  const desc = !!sort?.startsWith('-');
  const raw = (desc ? sort?.slice(1) : sort) ?? 'name';
  const key: SortKey = (
    ['name', 'status', 'lastCheckedAt', 'responseTimeMs', 'uptime24h'] as const
  ).includes(raw as SortKey)
    ? (raw as SortKey)
    : 'name';

  return [...list].sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === null && vb === null) return a.name.localeCompare(b.name);
    if (va === null) return 1;
    if (vb === null) return -1;
    const cmp = va < vb ? -1 : va > vb ? 1 : 0;
    return (desc ? -cmp : cmp) || a.name.localeCompare(b.name);
  });
}

const findMonitor = (id: string | readonly string[] | undefined) =>
  db.current.monitors.find((m) => m.id === id);

const blockedTarget = () =>
  errorResponse(422, 'This URL points to a private or disallowed address.', [
    { field: 'url', message: 'This URL points to a private or disallowed address.' },
  ]);

/** Simulate a check run (check-now): append a fresh check and update the status. */
function simulateCheck(m: MonitorRecord) {
  const list = db.current.checks.get(m.id) ?? [];
  const previous = list[0];
  const failing = m.status === MonitorStatus.DOWN;
  const base =
    previous?.responseTimeMs && previous.result === CheckResult.SUCCESS
      ? previous.responseTimeMs
      : 150;
  list.unshift({
    id: crypto.randomUUID(),
    monitorId: m.id,
    result: failing ? CheckResult.FAILURE : CheckResult.SUCCESS,
    httpStatus: failing ? (previous?.httpStatus ?? 503) : m.expectedStatus,
    responseTimeMs: Math.max(5, Math.round(base * (0.85 + Math.random() * 0.3))),
    errorType: failing ? (previous?.errorType ?? null) : null,
    errorMessage: failing ? (previous?.errorMessage ?? null) : null,
    checkedAt: new Date().toISOString(),
    diagnostics: failing ? (previous?.diagnostics ?? null) : null,
  });
  db.current.checks.set(m.id, list);
  if (m.status === MonitorStatus.PENDING) m.status = MonitorStatus.UP;
}

export const monitorHandlers = [
  http.get(api('/monitors'), async ({ request }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;

    const url = new URL(request.url);
    const { page, limit } = parsePagination(url);
    if (empty) return HttpResponse.json(paginate([], page, limit));

    const search = url.searchParams.get('search')?.trim().toLowerCase();
    const status = url.searchParams.get('status');
    const now = Date.now();

    let list = db.current.monitors.map((m) => toMonitorDto(m, now));
    if (search) {
      list = list.filter(
        (m) => m.name.toLowerCase().includes(search) || m.url.toLowerCase().includes(search),
      );
    }
    if (status && status in MonitorStatus) list = list.filter((m) => m.status === status);

    return HttpResponse.json(
      paginate(sortMonitors(list, url.searchParams.get('sort')), page, limit),
    );
  }),

  http.post(api('/monitors'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;

    const parsed = createMonitorSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);
    if (isBlockedTarget(parsed.data.url)) return blockedTarget();

    const now = new Date().toISOString();
    const record: MonitorRecord = {
      id: crypto.randomUUID(),
      ...parsed.data,
      expectedBodyContains: parsed.data.expectedBodyContains ?? null,
      // Same rule as the API: only POST keeps a body.
      requestBody: methodHasBody(parsed.data.method) ? parsed.data.requestBody || null : null,
      status: MonitorStatus.PENDING,
      sslExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    };
    db.current.monitors.push(record);
    db.current.checks.set(record.id, []);
    return HttpResponse.json(toMonitorDto(record), { status: 201 });
  }),

  http.get(api('/monitors/:id'), async ({ request, params }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    const m = findMonitor(params.id);
    if (!m || empty) return notFound('Monitor');
    return HttpResponse.json(toMonitorDto(m));
  }),

  http.patch(api('/monitors/:id'), async ({ request, params }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const m = findMonitor(params.id);
    if (!m) return notFound('Monitor');

    const parsed = updateMonitorSchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(parsed.error);
    if (parsed.data.url && isBlockedTarget(parsed.data.url)) return blockedTarget();

    const updates = Object.fromEntries(
      Object.entries(parsed.data).filter(([, v]) => v !== undefined),
    ) as Partial<MonitorRecord>;
    Object.assign(m, updates, { updatedAt: new Date().toISOString() });
    if (updates.requestBody === '' || !methodHasBody(m.method)) m.requestBody = null;
    return HttpResponse.json(toMonitorDto(m));
  }),

  http.delete(api('/monitors/:id'), async ({ request, params }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const data = db.current;
    const idx = data.monitors.findIndex((m) => m.id === params.id);
    if (idx < 0) return notFound('Monitor');
    const [removed] = data.monitors.splice(idx, 1);
    if (removed) {
      data.checks.delete(removed.id);
      data.incidents = data.incidents.filter((i) => i.monitorId !== removed.id);
    }
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(api('/monitors/:id/pause'), async ({ request, params }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const m = findMonitor(params.id);
    if (!m) return notFound('Monitor');
    m.status = MonitorStatus.PAUSED;
    m.updatedAt = new Date().toISOString();
    return HttpResponse.json(toMonitorDto(m));
  }),

  http.post(api('/monitors/:id/resume'), async ({ request, params }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const m = findMonitor(params.id);
    if (!m) return notFound('Monitor');
    m.status = MonitorStatus.PENDING;
    m.updatedAt = new Date().toISOString();
    return HttpResponse.json(toMonitorDto(m));
  }),

  http.post(api('/monitors/:id/check-now'), async ({ request, params }) => {
    const { response } = await dataPrelude(request);
    if (response) return response;
    const m = findMonitor(params.id);
    if (!m) return notFound('Monitor');
    if (m.status !== MonitorStatus.PAUSED) simulateCheck(m);
    return HttpResponse.json({ queued: true }, { status: 202 });
  }),

  http.get(api('/monitors/:id/checks'), async ({ request, params }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    const m = findMonitor(params.id);
    if (!m) return notFound('Monitor');

    const url = new URL(request.url);
    const { page, limit } = parsePagination(url);
    if (empty) return HttpResponse.json(paginate([], page, limit));

    const result = url.searchParams.get('result');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    let list = db.current.checks.get(m.id) ?? [];
    if (result === CheckResult.SUCCESS || result === CheckResult.FAILURE) {
      list = list.filter((c) => c.result === result);
    }
    if (from || to) {
      list = inWindow(list, from ? Date.parse(from) : 0, to ? Date.parse(to) : Infinity);
    }
    return HttpResponse.json(paginate(list.map(toCheckDto), page, limit));
  }),

  http.get(api('/monitors/:id/checks/:checkId'), async ({ request, params }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    const check = (db.current.checks.get(String(params.id)) ?? []).find(
      (c) => c.id === params.checkId,
    );
    if (!check || empty) return notFound('Check');
    return HttpResponse.json(check);
  }),

  http.get(api('/monitors/:id/metrics'), async ({ request, params }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    const m = findMonitor(params.id);
    if (!m) return notFound('Monitor');

    const url = new URL(request.url);
    const range = parseRange<MetricsRange>(
      url.searchParams.get('range'),
      ['1h', '24h', '7d', '30d'],
      '24h',
    );
    const from = Date.now() - RANGE_MS[range];
    const checks = empty ? [] : inWindow(db.current.checks.get(m.id) ?? [], from);
    const times = checks.map((c) => c.responseTimeMs);

    const body: MonitorMetricsDto = {
      range,
      avgMs: average(times),
      minMs: times.length ? Math.min(...times) : null,
      maxMs: times.length ? Math.max(...times) : null,
      p95Ms: percentile(times, 0.95),
      totalChecks: checks.length,
      failedChecks: checks.filter((c) => c.result === CheckResult.FAILURE).length,
      uptimePercentage: uptimeOf(checks),
      series: bucketize(checks, from, BUCKET_MS[range]).map(([t, group]) => {
        const ms = group.map((c) => c.responseTimeMs);
        return {
          t: new Date(t).toISOString(),
          avgMs: average(ms),
          maxMs: ms.length ? Math.max(...ms) : null,
          failures: group.filter((c) => c.result === CheckResult.FAILURE).length,
        };
      }),
    };
    return HttpResponse.json(body);
  }),

  http.get(api('/monitors/:id/uptime'), async ({ request, params }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    const m = findMonitor(params.id);
    if (!m) return notFound('Monitor');

    const checks = empty ? [] : (db.current.checks.get(m.id) ?? []);
    const now = Date.now();
    const today = new Date(now);
    today.setUTCHours(0, 0, 0, 0);

    const daily = Array.from({ length: 90 }, (_, i) => {
      const dayStart = today.getTime() - (89 - i) * DAY;
      const inDay = inWindow(checks, dayStart, dayStart + DAY - 1);
      return {
        date: new Date(dayStart).toISOString().slice(0, 10),
        uptimePercentage: uptimeOf(inDay),
        checks: inDay.length,
      };
    });

    const body: MonitorUptimeDto = {
      last24h: uptimeOf(inWindow(checks, now - DAY)),
      last7d: uptimeOf(inWindow(checks, now - 7 * DAY)),
      last30d: uptimeOf(inWindow(checks, now - 30 * DAY)),
      daily,
    };
    return HttpResponse.json(body);
  }),
];
