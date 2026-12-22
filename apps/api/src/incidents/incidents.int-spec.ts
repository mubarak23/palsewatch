import {
  CheckResult,
  IncidentEventType,
  IncidentSeverity,
  IncidentStatus,
} from '@pulsewatch/shared';
import { Incident, IncidentEvent, MonitorCheck } from '../database/entities';
import { createTestApp, registerUser, type Session, type TestApp } from '../test/app';

let t: TestApp;
let ada: Session;
let api: string;
let web: string;
const ids: Record<string, string> = {};

const MIN = 60_000;
const T0 = Date.parse('2026-12-01T12:00:00Z');
const at = (min: number) => new Date(T0 + min * MIN);

const get = (s: Session, url: string) => t.http().get(`/api${url}`).set('Cookie', s.cookie);

async function createMonitor(s: Session, name: string): Promise<string> {
  const res = await t
    .http()
    .post('/api/monitors')
    .set('Cookie', s.cookie)
    .send({ name, url: `https://payments.example.com/${name.toLowerCase()}` })
    .expect(201);
  return res.body.id;
}

async function saveIncident(monitorId: string, workspaceId: string, over: Partial<Incident>) {
  return t.dataSource.getRepository(Incident).save({
    monitorId,
    workspaceId,
    title: 'down',
    status: IncidentStatus.RESOLVED,
    severity: IncidentSeverity.MINOR,
    cause: 'Expected 200, got 503',
    ...over,
  });
}

beforeAll(async () => {
  t = await createTestApp();
});
beforeEach(async () => {
  await t.reset();
  ada = await registerUser(t, 'Ada');
  api = await createMonitor(ada, 'Api');
  web = await createMonitor(ada, 'Web');
  const ws = ada.workspace.id;
  ids.old = (
    await saveIncident(api, ws, {
      title: 'Api is down',
      startedAt: at(0),
      resolvedAt: at(10),
      durationSeconds: 600,
    })
  ).id;
  ids.web = (
    await saveIncident(web, ws, {
      title: 'Web is down',
      severity: IncidentSeverity.MAJOR,
      startedAt: at(60),
      resolvedAt: at(90),
      durationSeconds: 1800,
    })
  ).id;
  ids.open = (
    await saveIncident(api, ws, {
      title: 'Api is down',
      status: IncidentStatus.OPEN,
      startedAt: at(120),
      resolvedAt: null,
      durationSeconds: null,
    })
  ).id;
});
afterAll(() => t?.close());

describe('GET /api/incidents', () => {
  it('lists newest first with the monitor summary and pagination meta', async () => {
    const res = await get(ada, '/incidents?limit=2').expect(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(res.body.data.map((i: { id: string }) => i.id)).toEqual([ids.open, ids.web]);
    expect(res.body.data[1]).toEqual({
      id: ids.web,
      title: 'Web is down',
      status: 'RESOLVED',
      severity: 'MAJOR',
      cause: 'Expected 200, got 503',
      startedAt: at(60).toISOString(),
      resolvedAt: at(90).toISOString(),
      durationSeconds: 1800,
      monitor: { id: web, name: 'Web', url: 'https://payments.example.com/web' },
    });
    expect(res.body.data[0]).toMatchObject({
      status: 'OPEN',
      resolvedAt: null,
      durationSeconds: null,
    });
  });

  it('filters by status, monitor and start time', async () => {
    const list = async (q: string) =>
      (await get(ada, `/incidents?${q}`).expect(200)).body.data.map((i: { id: string }) => i.id);
    expect(await list('status=OPEN')).toEqual([ids.open]);
    expect(await list('status=RESOLVED')).toEqual([ids.web, ids.old]);
    expect(await list(`monitorId=${api}`)).toEqual([ids.open, ids.old]);
    expect(await list(`from=${at(60).toISOString()}`)).toEqual([ids.open, ids.web]);
    expect(await list(`to=${at(60).toISOString()}`)).toEqual([ids.web, ids.old]);
    expect(await list(`monitorId=${api}&status=RESOLVED`)).toEqual([ids.old]);
  });

  it('rejects bad filters with 400', async () => {
    await get(ada, '/incidents?status=CLOSED').expect(400);
    await get(ada, '/incidents?monitorId=nope').expect(400);
    await get(ada, '/incidents?from=yesterday').expect(400);
    await get(ada, '/incidents?limit=500').expect(400);
  });

  it("never shows another workspace's incidents", async () => {
    const eve = await registerUser(t, 'Eve');
    expect((await get(eve, '/incidents').expect(200)).body.meta.total).toBe(0);
    expect((await get(eve, `/incidents?monitorId=${api}`).expect(200)).body.data).toEqual([]);
  });
});

describe('GET /api/incidents/:id', () => {
  it('includes failed checks between start and resolve, newest first', async () => {
    const repo = t.dataSource.getRepository(MonitorCheck);
    const check = (min: number, result: CheckResult, monitorId = api) =>
      repo.save({
        monitorId,
        result,
        httpStatus: result === CheckResult.SUCCESS ? 200 : 503,
        responseTimeMs: 100,
        errorMessage: result === CheckResult.SUCCESS ? null : `fail at ${min}`,
        checkedAt: at(min),
      });
    await check(-1, CheckResult.FAILURE); // before the start
    await check(0, CheckResult.FAILURE);
    await check(5, CheckResult.SUCCESS); // not a failure
    await check(9, CheckResult.FAILURE);
    await check(10, CheckResult.FAILURE); // at the resolve time (inclusive)
    await check(11, CheckResult.FAILURE); // after
    await check(5, CheckResult.FAILURE, web); // another monitor

    const res = await get(ada, `/incidents/${ids.old}`).expect(200);
    expect(res.body).toMatchObject({ id: ids.old, monitor: { id: api, name: 'Api' } });
    expect(res.body.checksDuring.map((c: { errorMessage: string }) => c.errorMessage)).toEqual([
      'fail at 10',
      'fail at 9',
      'fail at 0',
    ]);
    expect(Object.keys(res.body.checksDuring[0]).sort()).toEqual(
      [
        'checkedAt',
        'errorMessage',
        'errorType',
        'httpStatus',
        'id',
        'monitorId',
        'responseTimeMs',
        'result',
      ].sort(),
    );
  });

  it('caps checksDuring at 50; an open incident runs until now', async () => {
    const recentStart = new Date(Date.now() - 2 * 60 * MIN);
    await t.dataSource.getRepository(Incident).update(ids.open!, { startedAt: recentStart });
    await t.dataSource.getRepository(MonitorCheck).insert(
      Array.from({ length: 60 }, (_, i) => ({
        monitorId: api,
        result: CheckResult.FAILURE,
        httpStatus: 503,
        responseTimeMs: 100,
        checkedAt: new Date(recentStart.getTime() + (i + 1) * MIN),
      })),
    );
    const res = await get(ada, `/incidents/${ids.open}`).expect(200);
    expect(res.body.checksDuring).toHaveLength(50);
    expect(res.body.checksDuring[0].checkedAt).toBe(
      new Date(recentStart.getTime() + 60 * MIN).toISOString(),
    );
  });

  it("404 for another workspace's incident, unknown ids and non-UUIDs; 401 without a session", async () => {
    const eve = await registerUser(t, 'Eve');
    for (const path of ['', '/events']) {
      await get(eve, `/incidents/${ids.old}${path}`).expect(404);
      await get(ada, `/incidents/00000000-0000-4000-8000-000000000000${path}`).expect(404);
      await get(ada, `/incidents/not-a-uuid${path}`).expect(404);
      await t.http().get(`/api/incidents/${ids.old}${path}`).expect(401);
    }
    await t.http().get('/api/incidents').expect(401);
  });
});

describe('GET /api/incidents/:id/events', () => {
  it('returns the timeline oldest first, lifecycle order within one timestamp', async () => {
    // Inserted out of order; FAILURE_CONFIRMED and INCIDENT_OPENED share a timestamp.
    await t.dataSource.getRepository(IncidentEvent).insert([
      {
        incidentId: ids.old,
        eventType: IncidentEventType.INCIDENT_RESOLVED,
        message: 'resolved',
        createdAt: at(10),
      },
      {
        incidentId: ids.old,
        eventType: IncidentEventType.INCIDENT_OPENED,
        message: 'opened',
        createdAt: at(1),
      },
      {
        incidentId: ids.old,
        eventType: IncidentEventType.CHECK_FAILED,
        message: 'failed',
        createdAt: at(0),
      },
      {
        incidentId: ids.old,
        eventType: IncidentEventType.FAILURE_CONFIRMED,
        message: 'confirmed',
        createdAt: at(1),
      },
      {
        incidentId: ids.old,
        eventType: IncidentEventType.SERVICE_RECOVERED,
        message: 'recovered',
        createdAt: at(9),
        metadata: { attempt: 1 },
      },
      {
        incidentId: ids.web,
        eventType: IncidentEventType.CHECK_FAILED,
        message: 'other',
        createdAt: at(60),
      },
    ]);
    const res = await get(ada, `/incidents/${ids.old}/events`).expect(200);
    expect(res.body.map((e: { eventType: string }) => e.eventType)).toEqual([
      'CHECK_FAILED',
      'FAILURE_CONFIRMED',
      'INCIDENT_OPENED',
      'SERVICE_RECOVERED',
      'INCIDENT_RESOLVED',
    ]);
    expect(res.body[3]).toEqual({
      id: expect.any(String),
      incidentId: ids.old,
      eventType: 'SERVICE_RECOVERED',
      message: 'recovered',
      metadata: { attempt: 1 },
      createdAt: at(9).toISOString(),
    });
  });
});
