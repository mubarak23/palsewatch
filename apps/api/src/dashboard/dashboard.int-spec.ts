import { CheckResult, IncidentSeverity, IncidentStatus } from '@pulsewatch/shared';
import { Incident, MonitorCheck } from '../database/entities';
import { createTestApp, registerUser, type Session, type TestApp } from '../test/app';

let t: TestApp;
let ada: Session;
let bob: Session;
let adaMonitor: string;

const get = (s: Session, url: string) => t.http().get(`/api${url}`).set('Cookie', s.cookie);

async function createMonitor(s: Session, name: string): Promise<string> {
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
});
beforeEach(async () => {
  await t.reset();
  ada = await registerUser(t, 'Ada');
  bob = await registerUser(t, 'Bob');
  adaMonitor = await createMonitor(ada, 'Payment API');
  const at = new Date(Date.now() - 2 * 60_000);
  await t.dataSource.getRepository(MonitorCheck).save([
    {
      monitorId: adaMonitor,
      result: CheckResult.SUCCESS,
      httpStatus: 200,
      responseTimeMs: 100,
      checkedAt: at,
    },
    {
      monitorId: adaMonitor,
      result: CheckResult.FAILURE,
      httpStatus: 503,
      responseTimeMs: 300,
      checkedAt: at,
    },
  ]);
  await t.dataSource.getRepository(Incident).save({
    monitorId: adaMonitor,
    workspaceId: ada.workspace.id,
    title: 'Payment API is down',
    status: IncidentStatus.OPEN,
    severity: IncidentSeverity.MINOR,
    cause: 'Expected 200, got 503',
    startedAt: at,
    resolvedAt: null,
    durationSeconds: null,
  });
});
afterAll(() => t?.close());

describe('dashboard endpoints', () => {
  it("only count the caller's workspace", async () => {
    await createMonitor(bob, 'Bob API');

    const a = (await get(ada, '/dashboard/overview').expect(200)).body;
    expect(a).toEqual({
      totalMonitors: 1,
      upMonitors: 0,
      downMonitors: 0,
      pausedMonitors: 0,
      uptimePercentage: 50,
      openIncidents: 1,
      avgResponseTimeMs: 200,
    });
    expect((await get(ada, '/dashboard/latest-checks').expect(200)).body).toHaveLength(2);
    expect((await get(ada, '/dashboard/recent-incidents').expect(200)).body).toEqual([
      expect.objectContaining({
        title: 'Payment API is down',
        status: 'OPEN',
        monitor: {
          id: adaMonitor,
          name: 'Payment API',
          url: 'https://payments.example.com/health',
        },
      }),
    ]);

    const b = (await get(bob, '/dashboard/overview').expect(200)).body;
    expect(b).toMatchObject({
      totalMonitors: 1,
      openIncidents: 0,
      uptimePercentage: null,
      avgResponseTimeMs: null,
    });
    expect((await get(bob, '/dashboard/latest-checks').expect(200)).body).toEqual([]);
    expect((await get(bob, '/dashboard/recent-incidents').expect(200)).body).toEqual([]);
    const series = (await get(bob, '/dashboard/response-times').expect(200)).body.series;
    expect(series).toHaveLength(96);
    expect(
      series.every((p: { avgMs: unknown; p95Ms: unknown }) => p.avgMs === null && p.p95Ms === null),
    ).toBe(true);
  });

  it('latest checks carry the monitor name and respect the limit', async () => {
    const res = await get(ada, '/dashboard/latest-checks?limit=1').expect(200);
    expect(res.body).toEqual([
      {
        id: expect.any(String),
        monitorId: adaMonitor,
        monitorName: 'Payment API',
        result: expect.any(String),
        httpStatus: expect.any(Number),
        responseTimeMs: expect.any(Number),
        checkedAt: expect.any(String),
      },
    ]);
  });

  it('validate range and limit', async () => {
    for (const range of ['24h', '7d', '30d']) {
      await get(ada, `/dashboard/overview?range=${range}`).expect(200);
      await get(ada, `/dashboard/response-times?range=${range}`).expect(200);
    }
    await get(ada, '/dashboard/overview?range=1h').expect(400); // per-monitor metrics only
    await get(ada, '/dashboard/response-times?range=90d').expect(400);
    for (const path of ['recent-incidents', 'latest-checks']) {
      await get(ada, `/dashboard/${path}?limit=0`).expect(400);
      await get(ada, `/dashboard/${path}?limit=51`).expect(400);
      await get(ada, `/dashboard/${path}?limit=abc`).expect(400);
    }
  });

  it('require a session', async () => {
    for (const path of ['overview', 'response-times', 'recent-incidents', 'latest-checks']) {
      await t.http().get(`/api/dashboard/${path}`).expect(401);
    }
  });
});
