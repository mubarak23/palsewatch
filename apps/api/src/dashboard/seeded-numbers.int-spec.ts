/**
 * Phase 4 acceptance (spec §14): the numbers on the dashboard and the monitor details page
 * match a manual computation over the seeded data. The expected values are computed here in
 * plain JS from the raw rows (bucket sizes copied from the spec table), not with the
 * services' SQL.
 */
import {
  CheckResult,
  IncidentStatus,
  MonitorStatus,
  type DashboardRange,
  type MetricsRange,
} from '@pulsewatch/shared';
import { MetricsService } from '../checks/metrics.service';
import { Incident, Monitor, MonitorCheck, User, Workspace } from '../database/entities';
import { DEMO_EMAIL, DEMO_PASSWORD, seed } from '../seed';
import { createTestApp, type TestApp } from '../test/app';
import { DashboardService } from './dashboard.service';

const NOW = new Date('2026-12-20T10:07:30Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Spec §6.5 bucket table. */
const SPEC: Record<MetricsRange, { range: number; bucket: number }> = {
  '1h': { range: HOUR, bucket: MIN },
  '24h': { range: DAY, bucket: 15 * MIN },
  '7d': { range: 7 * DAY, bucket: 2 * HOUR },
  '30d': { range: 30 * DAY, bucket: 6 * HOUR },
};

interface Row {
  id: string;
  monitorId: string;
  ok: boolean;
  responded: boolean;
  ms: number;
  at: number;
}

// ---------- reference implementation ----------

const round = (x: number) => Math.round(x);
const uptime = (rows: Row[]) =>
  rows.length === 0
    ? null
    : Math.round((rows.filter((r) => r.ok).length * 10000) / rows.length) / 100;
const mean = (xs: number[]) =>
  xs.length === 0 ? null : round(xs.reduce((a, b) => a + b, 0) / xs.length);
/**
 * Postgres percentile_cont (linear interpolation), rounded half up. Computed in integers
 * (hundredths) so exact halves round the right way; floats would give e.g. 1190.4999….
 */
function p95(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos100 = 95 * (s.length - 1); // position × 100
  const lo = Math.floor(pos100 / 100);
  const frac100 = pos100 - lo * 100;
  const hi = Math.min(lo + 1, s.length - 1);
  const value100 = s[lo]! * 100 + frac100 * (s[hi]! - s[lo]!);
  return Math.floor((value100 + 50) / 100);
}
const latencies = (rows: Row[]) => rows.filter((r) => r.responded).map((r) => r.ms);

function buckets(range: MetricsRange): number[] {
  const { range: len, bucket } = SPEC[range];
  const last = Math.floor(NOW.getTime() / bucket) * bucket;
  const n = len / bucket;
  return Array.from({ length: n }, (_, i) => last - (n - 1 - i) * bucket);
}
const inWindow = (rows: Row[], range: MetricsRange) => {
  const from = buckets(range)[0]!;
  return rows.filter((r) => r.at >= from && r.at <= NOW.getTime());
};
const inBucket = (rows: Row[], start: number, range: MetricsRange) =>
  rows.filter((r) => r.at >= start && r.at < start + SPEC[range].bucket);
const iso = (ms: number) => new Date(ms).toISOString();

// ---------- setup ----------

let t: TestApp;
let workspaceId: string;
let monitors: Monitor[];
let rows: Row[];

beforeAll(async () => {
  t = await createTestApp();
  await t.reset();
  await seed(t.dataSource, NOW.getTime());

  const user = await t.dataSource.getRepository(User).findOneByOrFail({ email: DEMO_EMAIL });
  workspaceId = (await t.dataSource.getRepository(Workspace).findOneByOrFail({ ownerId: user.id }))
    .id;
  monitors = await t.dataSource.getRepository(Monitor).findBy({ workspaceId });
  rows = (await t.dataSource.getRepository(MonitorCheck).find()).map((c) => ({
    id: c.id,
    monitorId: c.monitorId,
    ok: c.result === CheckResult.SUCCESS,
    responded: c.httpStatus !== null,
    ms: c.responseTimeMs,
    at: c.checkedAt.getTime(),
  }));
}, 60_000);
afterAll(() => t?.close());

it('the seed covers 30 days for every monitor, including failures with and without a response', () => {
  expect(monitors).toHaveLength(4);
  const oldest = Math.min(...rows.map((r) => r.at));
  expect(NOW.getTime() - oldest).toBeGreaterThan(29.9 * DAY);
  expect(rows.some((r) => !r.ok && r.responded)).toBe(true);
  expect(rows.some((r) => !r.ok && !r.responded)).toBe(true);
});

describe('monitor details', () => {
  it.each(['1h', '24h', '7d', '30d'] as const)('metrics %s match the raw rows', async (range) => {
    const service = t.app.get(MetricsService);
    for (const m of monitors) {
      const mine = rows.filter((r) => r.monitorId === m.id);
      const w = inWindow(mine, range);
      const actual = await service.metrics(workspaceId, m.id, range, NOW);
      const ms = latencies(w);
      expect({ monitor: m.name, ...actual }).toEqual({
        monitor: m.name,
        range,
        totalChecks: w.length,
        failedChecks: w.filter((r) => !r.ok).length,
        uptimePercentage: uptime(w),
        avgMs: mean(ms),
        minMs: ms.length ? Math.min(...ms) : null,
        maxMs: ms.length ? Math.max(...ms) : null,
        p95Ms: p95(ms),
        series: buckets(range).map((start) => {
          const b = inBucket(w, start, range);
          const bl = latencies(b);
          return {
            t: iso(start),
            avgMs: mean(bl),
            maxMs: bl.length ? Math.max(...bl) : null,
            failures: b.filter((r) => !r.ok).length,
          };
        }),
      });
    }
  });

  it('uptime (rolling windows and 90 UTC days) matches the raw rows', async () => {
    const service = t.app.get(MetricsService);
    const today = Math.floor(NOW.getTime() / DAY) * DAY;
    for (const m of monitors) {
      const mine = rows.filter((r) => r.monitorId === m.id && r.at <= NOW.getTime());
      const since = (ms: number) => mine.filter((r) => r.at >= NOW.getTime() - ms);
      const actual = await service.uptime(workspaceId, m.id, NOW);
      expect(actual).toEqual({
        last24h: uptime(since(DAY)),
        last7d: uptime(since(7 * DAY)),
        last30d: uptime(since(30 * DAY)),
        daily: Array.from({ length: 90 }, (_, i) => {
          const start = today - (89 - i) * DAY;
          const day = mine.filter((r) => r.at >= start && r.at < start + DAY);
          return {
            date: iso(start).slice(0, 10),
            uptimePercentage: uptime(day),
            checks: day.length,
          };
        }),
      });
    }
  });
});

describe('dashboard', () => {
  it.each(['24h', '7d', '30d'] as const)(
    'overview %s matches the raw rows',
    async (range: DashboardRange) => {
      const w = inWindow(rows, range);
      const openIncidents = await t.dataSource
        .getRepository(Incident)
        .countBy({ workspaceId, status: IncidentStatus.OPEN });
      const count = (s: MonitorStatus) => monitors.filter((m) => m.status === s).length;
      expect(await t.app.get(DashboardService).overview(workspaceId, range, NOW)).toEqual({
        totalMonitors: 4,
        upMonitors: count(MonitorStatus.UP),
        downMonitors: count(MonitorStatus.DOWN),
        pausedMonitors: count(MonitorStatus.PAUSED),
        uptimePercentage: uptime(w),
        openIncidents,
        avgResponseTimeMs: mean(latencies(w)),
      });
      expect(openIncidents).toBe(1);
      expect(count(MonitorStatus.DOWN)).toBe(1);
    },
  );

  it.each(['24h', '7d', '30d'] as const)(
    'response times %s match the raw rows',
    async (range: DashboardRange) => {
      const w = inWindow(rows, range);
      expect(await t.app.get(DashboardService).responseTimes(workspaceId, range, NOW)).toEqual({
        series: buckets(range).map((start) => {
          const bl = latencies(inBucket(w, start, range));
          return { t: iso(start), avgMs: mean(bl), p95Ms: p95(bl) };
        }),
      });
    },
  );

  it('recent incidents and latest checks match the raw rows', async () => {
    const service = t.app.get(DashboardService);
    const incidents = await t.dataSource
      .getRepository(Incident)
      .find({ where: { workspaceId }, order: { startedAt: 'DESC' } });
    const recent = await service.recentIncidents(workspaceId, 5);
    expect(recent.map((i) => i.id)).toEqual(incidents.map((i) => i.id));
    expect(recent[0]).toMatchObject({ status: 'OPEN', resolvedAt: null, durationSeconds: null });
    expect(recent[1]).toMatchObject({ status: 'RESOLVED', durationSeconds: 35 * 60 });

    const byName = new Map(monitors.map((m) => [m.id, m.name]));
    const expected = [...rows]
      .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1))
      .slice(0, 10)
      .map((r) => ({ id: r.id, monitorName: byName.get(r.monitorId), checkedAt: iso(r.at) }));
    const latest = await service.latestChecks(workspaceId, 10);
    expect(
      latest.map((c) => ({ id: c.id, monitorName: c.monitorName, checkedAt: c.checkedAt })),
    ).toEqual(expected);
  });

  it('the HTTP endpoints serve the same numbers to the demo user', async () => {
    const login = await t
      .http()
      .post('/api/auth/login')
      .send({ email: DEMO_EMAIL, password: DEMO_PASSWORD })
      .expect(200);
    const cookie = login.headers['set-cookie'] as unknown as string[];
    const get = (url: string) => t.http().get(`/api${url}`).set('Cookie', cookie).expect(200);

    // Ranged numbers depend on the real clock here, so compare the clock-free fields.
    const overview = (await get('/dashboard/overview?range=7d')).body;
    expect(overview).toMatchObject({ totalMonitors: 4, downMonitors: 1, openIncidents: 1 });
    expect((await get('/dashboard/response-times?range=30d')).body.series).toHaveLength(120);
    expect((await get('/dashboard/recent-incidents')).body).toHaveLength(2);
    expect((await get('/dashboard/latest-checks?limit=3')).body).toEqual(
      await t.app.get(DashboardService).latestChecks(workspaceId, 3),
    );
  });
});
