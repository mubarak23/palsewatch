import { CheckErrorType, CheckResult } from '@pulsewatch/shared';
import { MonitorCheck } from '../database/entities';
import { createTestApp, registerUser, type Session, type TestApp } from '../test/app';
import { MetricsService, UPTIME_DAYS } from './metrics.service';

let t: TestApp;
let ada: Session;
let monitorId: string;
let metrics: MetricsService;

const get = (s: Session, url: string) => t.http().get(`/api${url}`).set('Cookie', s.cookie);

/** Fixed clock for the exact-number tests. */
const NOW = new Date('2026-12-01T12:07:30Z');

interface Row {
  at: string;
  ok: boolean;
  status: number | null;
  ms: number;
}

async function insert(rows: Row[], id = monitorId): Promise<void> {
  await t.dataSource.getRepository(MonitorCheck).save(
    rows.map((r) => ({
      monitorId: id,
      result: r.ok ? CheckResult.SUCCESS : CheckResult.FAILURE,
      httpStatus: r.status,
      responseTimeMs: r.ms,
      errorType: r.ok
        ? null
        : r.status === null
          ? CheckErrorType.TIMEOUT
          : CheckErrorType.UNEXPECTED_STATUS,
      errorMessage: r.ok ? null : 'failed',
      diagnostics: null,
      checkedAt: new Date(r.at),
    })),
  );
}

const ok = (at: string, ms: number): Row => ({ at, ok: true, status: 200, ms });
const http503 = (at: string, ms: number): Row => ({ at, ok: false, status: 503, ms });
const timeout = (at: string, ms: number): Row => ({ at, ok: false, status: null, ms });

async function createMonitor(s: Session, name = 'Payment API'): Promise<string> {
  const res = await t
    .http()
    .post('/api/monitors')
    .set('Cookie', s.cookie)
    .send({ name, url: 'https://payments.example.com/health' })
    .expect(201);
  return res.body.id;
}

beforeAll(async () => {
  t = await createTestApp();
  metrics = t.app.get(MetricsService);
});
beforeEach(async () => {
  await t.reset();
  ada = await registerUser(t, 'Ada');
  monitorId = await createMonitor(ada);
});
afterAll(() => t?.close());

describe('MetricsService.metrics (fixed clock)', () => {
  beforeEach(() =>
    insert([
      ok('2026-12-01T12:07:10Z', 100),
      ok('2026-12-01T12:07:20Z', 300),
      http503('2026-12-01T12:06:59.999Z', 500), // responded: counts towards latency
      timeout('2026-12-01T12:05:00Z', 10_000), // no response: excluded from latency
      ok('2026-12-01T11:08:00Z', 200), // first 1h bucket (inclusive)
      ok('2026-12-01T11:07:59Z', 50), // just before the 1h window
      ok('2026-11-30T12:15:00Z', 80), // first 24h bucket (inclusive)
      ok('2026-11-30T12:14:59Z', 70), // within now-24h, but before the aligned 24h window
      ok('2026-12-01T12:07:31Z', 9999), // after now
    ]),
  );

  it('1h: summary over the aligned window, latency only from checks that responded', async () => {
    const m = await metrics.metrics(ada.workspace.id, monitorId, '1h', NOW);
    expect(m).toMatchObject({
      range: '1h',
      totalChecks: 5,
      failedChecks: 2,
      uptimePercentage: 60,
      avgMs: 275, // (100 + 300 + 500 + 200) / 4
      minMs: 100,
      maxMs: 500,
      p95Ms: 470, // percentile_cont over [100, 200, 300, 500]
    });
  });

  it('1h: 60 one-minute buckets aligned to the minute, empty ones null', async () => {
    const { series, failedChecks } = await metrics.metrics(ada.workspace.id, monitorId, '1h', NOW);
    expect(series).toHaveLength(60);
    expect(series[0]).toEqual({
      t: '2026-12-01T11:08:00.000Z',
      avgMs: 200,
      maxMs: 200,
      failures: 0,
    });
    expect(series[1]).toEqual({
      t: '2026-12-01T11:09:00.000Z',
      avgMs: null,
      maxMs: null,
      failures: 0,
    });
    expect(series.slice(-3)).toEqual([
      { t: '2026-12-01T12:05:00.000Z', avgMs: null, maxMs: null, failures: 1 }, // timeout only
      { t: '2026-12-01T12:06:00.000Z', avgMs: 500, maxMs: 500, failures: 1 },
      { t: '2026-12-01T12:07:00.000Z', avgMs: 200, maxMs: 300, failures: 0 },
    ]);
    expect(series.reduce((n, p) => n + p.failures, 0)).toBe(failedChecks);
  });

  it('24h: 96 fifteen-minute buckets aligned to the epoch, not to now - 24h', async () => {
    const m = await metrics.metrics(ada.workspace.id, monitorId, '24h', NOW);
    expect(m).toMatchObject({ totalChecks: 7, failedChecks: 2, uptimePercentage: 71.43 });
    expect(m.series).toHaveLength(96);
    expect(m.series[0]).toEqual({
      t: '2026-11-30T12:15:00.000Z',
      avgMs: 80,
      maxMs: 80,
      failures: 0,
    });
    expect(m.series.at(-5)).toEqual({
      t: '2026-12-01T11:00:00.000Z',
      avgMs: 125,
      maxMs: 200,
      failures: 0,
    });
    expect(m.series.at(-1)).toEqual({
      t: '2026-12-01T12:00:00.000Z',
      avgMs: 300,
      maxMs: 500,
      failures: 2,
    });
  });

  it('7d and 30d use 2 h and 6 h buckets', async () => {
    const d7 = await metrics.metrics(ada.workspace.id, monitorId, '7d', NOW);
    expect(d7.series).toHaveLength(84);
    expect(d7.series.at(-1)!.t).toBe('2026-12-01T12:00:00.000Z');
    expect(d7.totalChecks).toBe(8);

    const d30 = await metrics.metrics(ada.workspace.id, monitorId, '30d', NOW);
    expect(d30.series).toHaveLength(120);
    expect(d30.series[0]!.t).toBe('2026-11-01T18:00:00.000Z');
    expect(d30.series.at(-1)!.t).toBe('2026-12-01T12:00:00.000Z');
  });

  it('returns stable buckets for two clocks inside the same bucket', async () => {
    const a = await metrics.metrics(
      ada.workspace.id,
      monitorId,
      '24h',
      new Date('2026-12-01T12:00:01Z'),
    );
    const b = await metrics.metrics(
      ada.workspace.id,
      monitorId,
      '24h',
      new Date('2026-12-01T12:14:59Z'),
    );
    expect(a.series.map((p) => p.t)).toEqual(b.series.map((p) => p.t));
  });

  it('only counts the given monitor', async () => {
    const other = await createMonitor(ada, 'Other');
    await insert([http503('2026-12-01T12:07:00Z', 999)], other);
    const m = await metrics.metrics(ada.workspace.id, monitorId, '1h', NOW);
    expect(m.totalChecks).toBe(5);
    expect(m.maxMs).toBe(500);
  });
});

describe('MetricsService.uptime (fixed clock)', () => {
  beforeEach(() =>
    insert([
      ok('2026-12-01T12:07:10Z', 100),
      ok('2026-12-01T12:07:20Z', 100),
      http503('2026-12-01T12:06:59Z', 100),
      timeout('2026-12-01T12:05:00Z', 100),
      ok('2026-12-01T11:08:00Z', 100),
      ok('2026-12-01T00:00:00Z', 100), // first instant of the UTC day
      ok('2026-11-30T23:59:59.999Z', 100), // last instant of the previous UTC day
      ok('2026-11-30T12:07:31Z', 100), // inside the rolling 24h
      ok('2026-11-30T12:07:29Z', 100), // just outside it
      timeout('2026-11-25T00:00:00Z', 100), // 7d only
      ok('2026-11-05T12:00:00Z', 100), // 30d only
      ok('2026-10-31T12:00:00Z', 100), // daily only (31 days ago)
      ok('2026-09-02T12:00:00Z', 100), // before the 90-day bar
      ok('2026-12-01T12:07:31Z', 100), // after now
    ]),
  );

  it('rolling 24h / 7d / 30d windows ending now', async () => {
    const u = await metrics.uptime(ada.workspace.id, monitorId, NOW);
    // 24h: 8 checks, 6 ok. 7d: + 30 Nov 12:07:29 and the timeout = 10, 7 ok. 30d: + 5 Nov = 11, 8 ok.
    expect(u.last24h).toBe(75);
    expect(u.last7d).toBe(70);
    expect(u.last30d).toBe(72.73);
  });

  it(`${UPTIME_DAYS} UTC days ending today, oldest first, empty days null`, async () => {
    const { daily } = await metrics.uptime(ada.workspace.id, monitorId, NOW);
    expect(daily).toHaveLength(90);
    expect(daily[0]).toEqual({ date: '2026-09-03', uptimePercentage: null, checks: 0 });
    const byDate = Object.fromEntries(daily.map((d) => [d.date, d]));
    expect(byDate['2026-12-01']).toEqual({
      date: '2026-12-01',
      uptimePercentage: 66.67,
      checks: 6,
    });
    expect(byDate['2026-11-30']).toEqual({ date: '2026-11-30', uptimePercentage: 100, checks: 3 });
    expect(byDate['2026-11-25']).toEqual({ date: '2026-11-25', uptimePercentage: 0, checks: 1 });
    expect(byDate['2026-10-31']).toEqual({ date: '2026-10-31', uptimePercentage: 100, checks: 1 });
    expect(byDate['2026-11-29']).toEqual({ date: '2026-11-29', uptimePercentage: null, checks: 0 });
    expect(daily.at(-1)!.date).toBe('2026-12-01');
  });

  it('last24h matches MonitorDto.uptimePercentage', async () => {
    const recent = new Date(Date.now() - 60_000).toISOString();
    const id = await createMonitor(ada, 'Recent');
    await insert([ok(recent, 100), ok(recent, 100), http503(recent, 100)], id);
    const [dto, u] = await Promise.all([
      get(ada, `/monitors/${id}`).expect(200),
      get(ada, `/monitors/${id}/uptime`).expect(200),
    ]);
    expect(u.body.last24h).toBe(66.67);
    expect(dto.body.uptimePercentage).toBe(u.body.last24h);
  });
});

describe('GET /api/monitors/:id/metrics and /uptime', () => {
  it('defaults to 24h and returns the contract shape', async () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    await insert([ok(at, 120), timeout(at, 10_000)]);
    const res = await get(ada, `/monitors/${monitorId}/metrics`).expect(200);
    expect(res.body).toMatchObject({
      range: '24h',
      totalChecks: 2,
      failedChecks: 1,
      uptimePercentage: 50,
      avgMs: 120,
      minMs: 120,
      maxMs: 120,
      p95Ms: 120,
    });
    expect(res.body.series).toHaveLength(96);
    expect(Object.keys(res.body.series[0]).sort()).toEqual(
      ['avgMs', 'failures', 't', 'maxMs'].sort(),
    );
  });

  it('accepts every range and rejects others with 400', async () => {
    for (const [range, buckets] of [
      ['1h', 60],
      ['24h', 96],
      ['7d', 84],
      ['30d', 120],
    ] as const) {
      const res = await get(ada, `/monitors/${monitorId}/metrics?range=${range}`).expect(200);
      expect(res.body.range).toBe(range);
      expect(res.body.series).toHaveLength(buckets);
    }
    await get(ada, `/monitors/${monitorId}/metrics?range=90d`).expect(400);
  });

  it('a monitor without checks has null stats and empty buckets', async () => {
    const m = await get(ada, `/monitors/${monitorId}/metrics?range=1h`).expect(200);
    expect(m.body).toMatchObject({
      avgMs: null,
      minMs: null,
      maxMs: null,
      p95Ms: null,
      totalChecks: 0,
      failedChecks: 0,
      uptimePercentage: null,
    });
    expect(
      m.body.series.every(
        (p: { avgMs: unknown; failures: number }) => p.avgMs === null && p.failures === 0,
      ),
    ).toBe(true);

    const u = await get(ada, `/monitors/${monitorId}/uptime`).expect(200);
    expect(u.body).toMatchObject({ last24h: null, last7d: null, last30d: null });
    expect(u.body.daily).toHaveLength(90);
    expect(u.body.daily.at(-1).date).toBe(new Date().toISOString().slice(0, 10));
  });

  it("404 for another workspace's monitor, unknown ids and non-UUIDs; 401 without a session", async () => {
    const bob = await registerUser(t, 'Bob');
    for (const path of ['metrics', 'uptime']) {
      await get(bob, `/monitors/${monitorId}/${path}`).expect(404);
      await get(ada, `/monitors/00000000-0000-4000-8000-000000000000/${path}`).expect(404);
      await get(ada, `/monitors/not-a-uuid/${path}`).expect(404);
      await t.http().get(`/api/monitors/${monitorId}/${path}`).expect(401);
    }
  });
});
