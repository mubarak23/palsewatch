import { CheckErrorType, CheckResult } from '@pulsewatch/shared';
import { MonitorCheck } from '../database/entities';
import { createTestApp, registerUser, type Session, type TestApp } from '../test/app';

let t: TestApp;
let ada: Session;
let monitorId: string;
const ids: Record<string, string> = {};

const get = (s: Session, url: string) => t.http().get(`/api${url}`).set('Cookie', s.cookie);

beforeAll(async () => {
  t = await createTestApp();
});
beforeEach(async () => {
  await t.reset();
  ada = await registerUser(t, 'Ada');
  const res = await t
    .http()
    .post('/api/monitors')
    .set('Cookie', ada.cookie)
    .send({ name: 'Payment API', url: 'https://payments.example.com/health' })
    .expect(201);
  monitorId = res.body.id;

  // 5 checks, one minute apart; minute 2 failed.
  const base = Date.parse('2026-12-01T12:00:00Z');
  const repo = t.dataSource.getRepository(MonitorCheck);
  for (let i = 0; i < 5; i++) {
    const failed = i === 2;
    const saved = await repo.save({
      monitorId,
      result: failed ? CheckResult.FAILURE : CheckResult.SUCCESS,
      httpStatus: failed ? 503 : 200,
      responseTimeMs: 100 + i,
      errorType: failed ? CheckErrorType.UNEXPECTED_STATUS : null,
      errorMessage: failed ? 'Expected 200, got 503' : null,
      diagnostics: failed
        ? { resolvedIp: '93.184.216.35', redirectChain: [], bodySnippet: 'Service Unavailable' }
        : null,
      checkedAt: new Date(base + i * 60_000),
    });
    ids[`m${i}`] = saved.id;
  }
});
afterAll(() => t?.close());

describe('GET /api/monitors/:id/checks', () => {
  it('lists checks newest first with pagination meta, without diagnostics', async () => {
    const res = await get(ada, `/monitors/${monitorId}/checks?limit=2`).expect(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 2, total: 5, totalPages: 3 });
    expect(res.body.data).toEqual([
      {
        id: ids.m4,
        monitorId,
        result: 'SUCCESS',
        httpStatus: 200,
        responseTimeMs: 104,
        errorType: null,
        errorMessage: null,
        checkedAt: '2026-12-01T12:04:00.000Z',
      },
      expect.objectContaining({ id: ids.m3 }),
    ]);
    expect(res.body.data[0]).not.toHaveProperty('diagnostics');

    const page3 = await get(ada, `/monitors/${monitorId}/checks?limit=2&page=3`).expect(200);
    expect(page3.body.data.map((c: { id: string }) => c.id)).toEqual([ids.m0]);
  });

  it('filters by result', async () => {
    const res = await get(ada, `/monitors/${monitorId}/checks?result=FAILURE`).expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ id: ids.m2, errorType: 'UNEXPECTED_STATUS', httpStatus: 503 }),
    ]);
  });

  it('filters by an inclusive from/to range', async () => {
    const res = await get(
      ada,
      `/monitors/${monitorId}/checks?from=2026-12-01T12:01:00Z&to=2026-12-01T12:03:00Z`,
    ).expect(200);
    expect(res.body.data.map((c: { id: string }) => c.id)).toEqual([ids.m3, ids.m2, ids.m1]);
  });

  it.each(['result=BROKEN', 'from=yesterday', 'limit=0', 'page=abc'])('rejects ?%s', async (qs) => {
    await get(ada, `/monitors/${monitorId}/checks?${qs}`).expect(400);
  });

  it("returns 404 for another workspace's monitor and malformed ids", async () => {
    const eve = await registerUser(t, 'Eve');
    await get(eve, `/monitors/${monitorId}/checks`).expect(404);
    await get(ada, '/monitors/not-a-uuid/checks').expect(404);
    await get(ada, '/monitors/7b0d7a52-1f3c-4a8e-9a55-444444444444/checks').expect(404);
  });

  it('requires auth', async () => {
    await t.http().get(`/api/monitors/${monitorId}/checks`).expect(401);
  });
});

describe('GET /api/monitors/:id/checks/:checkId', () => {
  it('returns the full check with diagnostics', async () => {
    const res = await get(ada, `/monitors/${monitorId}/checks/${ids.m2}`).expect(200);
    expect(res.body).toEqual({
      id: ids.m2,
      monitorId,
      result: 'FAILURE',
      httpStatus: 503,
      responseTimeMs: 102,
      errorType: 'UNEXPECTED_STATUS',
      errorMessage: 'Expected 200, got 503',
      checkedAt: '2026-12-01T12:02:00.000Z',
      diagnostics: {
        resolvedIp: '93.184.216.35',
        redirectChain: [],
        bodySnippet: 'Service Unavailable',
      },
    });
  });

  it('only finds a check under its own monitor and workspace', async () => {
    const other = await t
      .http()
      .post('/api/monitors')
      .set('Cookie', ada.cookie)
      .send({ name: 'Other', url: 'https://api.example.com/' })
      .expect(201);
    await get(ada, `/monitors/${other.body.id}/checks/${ids.m2}`).expect(404);

    const eve = await registerUser(t, 'Eve');
    await get(eve, `/monitors/${monitorId}/checks/${ids.m2}`).expect(404);
    await get(ada, `/monitors/${monitorId}/checks/nope`).expect(404);
  });
});
