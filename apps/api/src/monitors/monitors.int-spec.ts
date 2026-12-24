import { getQueueToken } from '@nestjs/bullmq';
import { CheckResult, IncidentStatus, MonitorStatus } from '@pulsewatch/shared';
import type { Queue } from 'bullmq';
import { Incident, IncidentEvent, Monitor, MonitorCheck } from '../database/entities';
import { createTestApp, registerUser, type Session, type TestApp } from '../test/app';
import { MAINTENANCE_QUEUE, SSL_SCAN_JOB } from '../queues/queues.constants';
import { BLOCKED_TARGET_MESSAGE } from './monitors.service';

let t: TestApp;
let ada: Session;

beforeAll(async () => {
  t = await createTestApp();
});
beforeEach(async () => {
  await t.reset();
  ada = await registerUser(t, 'Ada');
});
afterAll(() => t?.close());

const DAY_MS = 86_400_000;

const as = (s: Session) => ({
  get: (url: string) => t.http().get(`/api${url}`).set('Cookie', s.cookie),
  post: (url: string, body?: object) =>
    t.http().post(`/api${url}`).set('Cookie', s.cookie).send(body),
  patch: (url: string, body: object) =>
    t.http().patch(`/api${url}`).set('Cookie', s.cookie).send(body),
  delete: (url: string) => t.http().delete(`/api${url}`).set('Cookie', s.cookie),
});

const create = (s: Session, body: Record<string, unknown> = {}) =>
  as(s).post('/monitors', {
    name: 'Payment API',
    url: 'https://payments.example.com/health',
    ...body,
  });

async function createOk(s: Session, body: Record<string, unknown> = {}) {
  const res = await create(s, body).expect(201);
  return res.body as { id: string } & Record<string, unknown>;
}

describe('POST /api/monitors', () => {
  it('creates a PENDING monitor with defaults', async () => {
    const res = await create(ada).expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Payment API',
      url: 'https://payments.example.com/health',
      method: 'GET',
      intervalSeconds: 60,
      timeoutMs: 10000,
      expectedStatus: 200,
      expectedBodyContains: null,
      requestBody: null,
      headers: {},
      alertsEnabled: true,
      showOnStatusPage: true,
      status: 'PENDING',
      responseTimeMs: null,
      httpStatus: null,
      uptimePercentage: null,
      lastCheckedAt: null,
      sslExpiresAt: null,
      openIncidentId: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
  });

  it('accepts every field (the web form payload)', async () => {
    const res = await create(ada, {
      method: 'HEAD',
      intervalSeconds: 300,
      timeoutMs: 15000,
      expectedStatus: 204,
      expectedBodyContains: 'ok',
      headers: { 'X-Api-Key': 'secret' },
      alertsEnabled: false,
      showOnStatusPage: false,
    }).expect(201);
    expect(res.body).toMatchObject({
      method: 'HEAD',
      intervalSeconds: 300,
      timeoutMs: 15000,
      expectedStatus: 204,
      expectedBodyContains: 'ok',
      headers: { 'X-Api-Key': 'secret' },
      alertsEnabled: false,
      showOnStatusPage: false,
    });
  });

  it('creates a POST monitor with a request body', async () => {
    const res = await create(ada, {
      method: 'POST',
      requestBody: '{"ping":true}',
      headers: { 'Content-Type': 'application/json' },
    }).expect(201);
    expect(res.body).toMatchObject({ method: 'POST', requestBody: '{"ping":true}' });
    const row = await t.dataSource.getRepository(Monitor).findOneByOrFail({ id: res.body.id });
    expect(row.requestBody).toBe('{"ping":true}');
  });

  it('stores no body for GET/HEAD, or an empty POST body, as null', async () => {
    expect((await createOk(ada, { method: 'GET', requestBody: 'x' })).requestBody).toBeNull();
    expect((await createOk(ada, { method: 'HEAD', requestBody: 'x' })).requestBody).toBeNull();
    expect((await createOk(ada, { method: 'POST', requestBody: '' })).requestBody).toBeNull();
    expect((await createOk(ada, { method: 'POST' })).requestBody).toBeNull();
  });

  it.each([
    [{ name: '' }, 'name'],
    [{ url: 'not a url' }, 'url'],
    [{ url: 'ftp://files.example.com' }, 'url'],
    [{ intervalSeconds: 45 }, 'intervalSeconds'],
    [{ timeoutMs: 45000 }, 'timeoutMs'],
    [{ timeoutMs: 500 }, 'timeoutMs'],
    [{ expectedStatus: 99 }, 'expectedStatus'],
    [{ method: 'PUT' }, 'method'],
    [{ method: 'post' }, 'method'],
    [{ method: 'POST', requestBody: 'x'.repeat(10_001) }, 'requestBody'],
    [{ method: 'POST', requestBody: { ping: true } }, 'requestBody'],
    [{ expectedBodyContains: 'x'.repeat(201) }, 'expectedBodyContains'],
    [{ headers: { Host: 'evil.example.com' } }, 'headers'],
    [{ headers: { 'Content-Length': '1' } }, 'headers'],
    [{ headers: { 'Transfer-Encoding': 'chunked' } }, 'headers'],
    [{ headers: { Connection: 'close' } }, 'headers'],
    [
      { headers: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`X-H${i}`, 'v'])) },
      'headers',
    ],
    [{ headers: { 'X-Bad': 'a\r\nInjected: 1' } }, 'headers'],
    [{ url: `https://api.example.com/${'a'.repeat(2048)}` }, 'url'],
  ])('rejects %j with a 400 on %s', async (body, field) => {
    const res = await create(ada, body).expect(400);
    expect(res.body.message).toBe('Validation failed');
    expect(res.body.details.map((d: { field: string }) => d.field)).toContain(field);
  });

  it.each([
    'http://127.0.0.1/health',
    'http://localhost:8080/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://2130706433/',
    'https://intranet.example.com/',
    'https://api.example.com:6379/',
    'http://user:pass@api.example.com/',
  ])('returns 422 for the blocked target %s', async (url) => {
    const res = await create(ada, { url }).expect(422);
    expect(res.body).toEqual({
      statusCode: 422,
      error: 'Unprocessable Entity',
      message: BLOCKED_TARGET_MESSAGE,
      details: [{ field: 'url', message: BLOCKED_TARGET_MESSAGE }],
    });
    expect(await t.dataSource.getRepository(Monitor).count()).toBe(0);
  });

  it('returns 400 on the url field when the hostname does not resolve', async () => {
    const res = await create(ada, { url: 'https://does-not-exist.example.net/' }).expect(400);
    expect(res.body.details).toEqual([
      { field: 'url', message: 'Could not resolve the URL hostname' },
    ]);
  });

  it('requires auth', async () => {
    await t
      .http()
      .post('/api/monitors')
      .send({ name: 'x', url: 'https://api.example.com' })
      .expect(401);
  });
});

describe('GET /api/monitors', () => {
  const names = (res: { body: { data: { name: string }[] } }) => res.body.data.map((m) => m.name);

  async function seedList() {
    const repo = t.dataSource.getRepository(Monitor);
    const base = { workspaceId: ada.workspace.id, url: 'https://api.example.com/' };
    const now = Date.now();
    return repo.save([
      {
        ...base,
        name: 'Payment API',
        url: 'https://payments.example.com/health',
        status: MonitorStatus.UP,
        lastResponseTimeMs: 120,
        lastCheckedAt: new Date(now - 60_000),
      },
      {
        ...base,
        name: 'auth service',
        status: MonitorStatus.DOWN,
        lastResponseTimeMs: 900,
        lastCheckedAt: new Date(now - 30_000),
      },
      {
        ...base,
        name: 'Billing',
        status: MonitorStatus.PAUSED,
        lastResponseTimeMs: 300,
        lastCheckedAt: new Date(now - 120_000),
      },
      { ...base, name: 'Search 100%_done', status: MonitorStatus.PENDING },
    ]);
  }

  it('lists with pagination meta, sorted by name by default (case-insensitive)', async () => {
    await seedList();
    const res = await as(ada).get('/monitors').expect(200);
    expect(names(res)).toEqual(['auth service', 'Billing', 'Payment API', 'Search 100%_done']);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 4, totalPages: 1 });
  });

  it('paginates', async () => {
    await seedList();
    const res = await as(ada).get('/monitors?page=2&limit=3').expect(200);
    expect(names(res)).toEqual(['Search 100%_done']);
    expect(res.body.meta).toEqual({ page: 2, limit: 3, total: 4, totalPages: 2 });
  });

  it('searches name and url with ILIKE, treating % and _ literally', async () => {
    await seedList();
    expect(names(await as(ada).get('/monitors?search=PAYMENTS.example').expect(200))).toEqual([
      'Payment API',
    ]);
    expect(names(await as(ada).get('/monitors?search=AUTH').expect(200))).toEqual(['auth service']);
    expect(names(await as(ada).get('/monitors?search=100%25_').expect(200))).toEqual([
      'Search 100%_done',
    ]);
    expect(names(await as(ada).get('/monitors?search=%25').expect(200))).toEqual([
      'Search 100%_done',
    ]);
  });

  it('filters by status', async () => {
    await seedList();
    expect(names(await as(ada).get('/monitors?status=DOWN').expect(200))).toEqual(['auth service']);
  });

  it.each([
    ['status', ['auth service', 'Search 100%_done', 'Payment API', 'Billing']],
    ['-status', ['Billing', 'Payment API', 'Search 100%_done', 'auth service']],
    ['responseTimeMs', ['Payment API', 'Billing', 'auth service', 'Search 100%_done']],
    ['-responseTimeMs', ['auth service', 'Billing', 'Payment API', 'Search 100%_done']],
    ['-lastCheckedAt', ['auth service', 'Payment API', 'Billing', 'Search 100%_done']],
    ['-name', ['Search 100%_done', 'Payment API', 'Billing', 'auth service']],
  ])('sorts by %s (nulls last)', async (sort, expected) => {
    await seedList();
    expect(names(await as(ada).get(`/monitors?sort=${sort}`).expect(200))).toEqual(expected);
  });

  it('computes 24h uptime from checks and sorts by it', async () => {
    const [payment, auth] = await seedList();
    const checks = t.dataSource.getRepository(MonitorCheck);
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);
    const check = (monitorId: string, result: CheckResult, minutesAgo: number) => ({
      monitorId,
      result,
      responseTimeMs: 100,
      checkedAt: at(minutesAgo),
    });
    await checks.save([
      // Payment: 3/4 successful in the window; an old failure outside it is ignored.
      check(payment!.id, CheckResult.SUCCESS, 1),
      check(payment!.id, CheckResult.SUCCESS, 2),
      check(payment!.id, CheckResult.SUCCESS, 3),
      check(payment!.id, CheckResult.FAILURE, 4),
      check(payment!.id, CheckResult.FAILURE, 25 * 60),
      // Auth: 1/3.
      check(auth!.id, CheckResult.SUCCESS, 1),
      check(auth!.id, CheckResult.FAILURE, 2),
      check(auth!.id, CheckResult.FAILURE, 3),
    ]);

    const res = await as(ada).get('/monitors?sort=-uptime24h').expect(200);
    expect(
      res.body.data.map((m: { name: string; uptimePercentage: number | null }) => [
        m.name,
        m.uptimePercentage,
      ]),
    ).toEqual([
      ['Payment API', 75],
      ['auth service', 33.33],
      ['Billing', null],
      ['Search 100%_done', null],
    ]);
  });

  it('includes the open incident id', async () => {
    const [payment] = await seedList();
    const incident = await t.dataSource.getRepository(Incident).save({
      monitorId: payment!.id,
      workspaceId: ada.workspace.id,
      title: 'Payment API is down',
      status: IncidentStatus.OPEN,
      cause: 'Expected 200, got 503',
      startedAt: new Date(),
    });
    const res = await as(ada).get(`/monitors/${payment!.id}`).expect(200);
    expect(res.body.openIncidentId).toBe(incident.id);
  });

  it.each(['sort=bogus', 'status=BROKEN', 'limit=101', 'page=0', 'limit=abc'])(
    'rejects ?%s',
    async (qs) => {
      await as(ada).get(`/monitors?${qs}`).expect(400);
    },
  );
});

describe('GET/PATCH/DELETE /api/monitors/:id', () => {
  it('gets, updates and deletes a monitor', async () => {
    const { id } = await createOk(ada);
    await as(ada).get(`/monitors/${id}`).expect(200);

    const updated = await as(ada)
      .patch(`/monitors/${id}`, {
        name: 'Payments v2',
        intervalSeconds: 600,
        expectedBodyContains: '',
        headers: { Accept: 'application/json' },
      })
      .expect(200);
    expect(updated.body).toMatchObject({
      id,
      name: 'Payments v2',
      intervalSeconds: 600,
      url: 'https://payments.example.com/health',
      expectedBodyContains: null,
      headers: { Accept: 'application/json' },
    });

    await as(ada).delete(`/monitors/${id}`).expect(204);
    await as(ada).get(`/monitors/${id}`).expect(404);
  });

  it('updates the request body, and drops it when the method leaves POST', async () => {
    const m = await createOk(ada, { method: 'POST', requestBody: 'a' });
    const edited = await as(ada).patch(`/monitors/${m.id}`, { requestBody: 'b' }).expect(200);
    expect(edited.body).toMatchObject({ method: 'POST', requestBody: 'b' });

    const cleared = await as(ada).patch(`/monitors/${m.id}`, { requestBody: null }).expect(200);
    expect(cleared.body.requestBody).toBeNull();

    await as(ada).patch(`/monitors/${m.id}`, { requestBody: 'c' }).expect(200);
    const toGet = await as(ada).patch(`/monitors/${m.id}`, { method: 'GET' }).expect(200);
    expect(toGet.body).toMatchObject({ method: 'GET', requestBody: null });

    // A body sent along with GET is ignored too.
    const ignored = await as(ada)
      .patch(`/monitors/${m.id}`, { requestBody: 'ignored' })
      .expect(200);
    expect(ignored.body.requestBody).toBeNull();
  });

  it('re-checks the URL on update', async () => {
    const { id } = await createOk(ada);
    await as(ada).patch(`/monitors/${id}`, { url: 'http://10.0.0.1/' }).expect(422);
    await as(ada).patch(`/monitors/${id}`, { url: 'https://api.example.com/v2' }).expect(200);
  });

  it('validates partial updates', async () => {
    const { id } = await createOk(ada);
    await as(ada).patch(`/monitors/${id}`, { timeoutMs: 0 }).expect(400);
    await as(ada).patch(`/monitors/${id}`, { status: 'UP' }).expect(400); // not writable
  });

  it('returns 404 for unknown and malformed ids', async () => {
    await as(ada).get('/monitors/7b0d7a52-1f3c-4a8e-9a55-111111111111').expect(404);
    await as(ada).get('/monitors/not-a-uuid').expect(404);
  });
});

describe('pause and resume', () => {
  it('pause sets PAUSED and resets streaks; resume sets PENDING', async () => {
    const { id } = await createOk(ada);
    await t.dataSource
      .getRepository(Monitor)
      .update(id, { status: MonitorStatus.DOWN, consecutiveFailures: 3 });

    const paused = await as(ada).post(`/monitors/${id}/pause`).expect(200);
    expect(paused.body.status).toBe('PAUSED');
    const entity = await t.dataSource.getRepository(Monitor).findOneByOrFail({ id });
    expect(entity.consecutiveFailures).toBe(0);

    const resumed = await as(ada).post(`/monitors/${id}/resume`).expect(200);
    expect(resumed.body.status).toBe('PENDING');
  });

  it('pause resolves an open incident ("monitor paused", no recovery) and clears openIncidentId', async () => {
    const { id } = await createOk(ada);
    const startedAt = new Date(Date.now() - 5 * 60_000);
    await t.dataSource.getRepository(Monitor).update(id, { status: MonitorStatus.DOWN });
    const incident = await t.dataSource.getRepository(Incident).save({
      monitorId: id,
      workspaceId: ada.workspace.id,
      title: 'Payment API is down',
      status: IncidentStatus.OPEN,
      cause: 'Expected 200, got 503',
      startedAt,
    });
    expect((await as(ada).get(`/monitors/${id}`).expect(200)).body.openIncidentId).toBe(
      incident.id,
    );

    const paused = await as(ada).post(`/monitors/${id}/pause`).expect(200);
    expect(paused.body).toMatchObject({ status: 'PAUSED', openIncidentId: null });

    const resolved = await t.dataSource
      .getRepository(Incident)
      .findOneByOrFail({ id: incident.id });
    expect(resolved.status).toBe(IncidentStatus.RESOLVED);
    expect(resolved.durationSeconds).toBeGreaterThanOrEqual(300);
    expect(resolved.resolvedAt!.getTime()).toBeGreaterThan(startedAt.getTime());
    const events = await t.dataSource
      .getRepository(IncidentEvent)
      .findBy({ incidentId: incident.id });
    expect(events.map((e) => [e.eventType, e.message])).toEqual([
      ['INCIDENT_RESOLVED', 'Resolved: monitor paused'],
    ]);
  });

  it('pause without an open incident leaves resolved incidents alone', async () => {
    const { id } = await createOk(ada);
    const old = await t.dataSource.getRepository(Incident).save({
      monitorId: id,
      workspaceId: ada.workspace.id,
      title: 'Payment API is down',
      status: IncidentStatus.RESOLVED,
      cause: 'x',
      startedAt: new Date(Date.now() - DAY_MS),
      resolvedAt: new Date(Date.now() - DAY_MS + 60_000),
      durationSeconds: 60,
    });
    await as(ada).post(`/monitors/${id}/pause`).expect(200);
    expect(
      await t.dataSource.getRepository(Incident).findOneByOrFail({ id: old.id }),
    ).toMatchObject({
      durationSeconds: 60,
    });
    expect(await t.dataSource.getRepository(IncidentEvent).countBy({ incidentId: old.id })).toBe(0);
  });

  it('resume leaves a monitor that is not paused unchanged', async () => {
    const { id } = await createOk(ada);
    await t.dataSource.getRepository(Monitor).update(id, { status: MonitorStatus.UP });
    const res = await as(ada).post(`/monitors/${id}/resume`).expect(200);
    expect(res.body.status).toBe('UP');
  });
});

describe('workspace isolation', () => {
  it("another user can't list, read, change, pause or delete someone else's monitors (404)", async () => {
    const { id } = await createOk(ada);
    const eve = await registerUser(t, 'Eve');

    const list = await as(eve).get('/monitors').expect(200);
    expect(list.body.data).toEqual([]);
    expect(list.body.meta.total).toBe(0);

    await as(eve).get(`/monitors/${id}`).expect(404);
    await as(eve).patch(`/monitors/${id}`, { name: 'pwned' }).expect(404);
    await as(eve).post(`/monitors/${id}/pause`).expect(404);
    await as(eve).post(`/monitors/${id}/resume`).expect(404);
    await as(eve).delete(`/monitors/${id}`).expect(404);

    // Ada's monitor is untouched.
    const own = await as(ada).get(`/monitors/${id}`).expect(200);
    expect(own.body).toMatchObject({ name: 'Payment API', status: 'PENDING' });
  });
});

describe('scheduling (BullMQ)', () => {
  const schedulers = async () =>
    Object.fromEntries(
      (await t.checksQueue.getJobSchedulers(0, -1)).map((s) => [s.key, s.every ?? null]),
    );
  const queuedChecks = () => t.checksQueue.getJobs(['waiting', 'delayed', 'prioritized']);

  it('create schedules the monitor and queues an immediate first check', async () => {
    const { id } = await createOk(ada, { intervalSeconds: 300 });
    expect(await schedulers()).toEqual({ [`monitor:${id}`]: 300_000 });
    const jobs = await queuedChecks();
    expect(jobs.map((j) => [j.name, j.data, j.delay])).toEqual([['check', { monitorId: id }, 0]]);
  });

  it('update re-schedules only when the interval or URL changes', async () => {
    const { id } = await createOk(ada);
    const ids = async () => (await queuedChecks()).map((j) => j.id).sort();
    const before = await ids();

    await as(ada).patch(`/monitors/${id}`, { name: 'Renamed' }).expect(200);
    expect(await ids()).toEqual(before); // no extra check for a rename

    await as(ada).patch(`/monitors/${id}`, { intervalSeconds: 600 }).expect(200);
    expect(await schedulers()).toEqual({ [`monitor:${id}`]: 600_000 });
  });

  it('pause removes the scheduler; resume restores it', async () => {
    const { id } = await createOk(ada);
    await as(ada).post(`/monitors/${id}/pause`).expect(200);
    expect(await schedulers()).toEqual({});

    await as(ada).post(`/monitors/${id}/resume`).expect(200);
    expect(await schedulers()).toEqual({ [`monitor:${id}`]: 60_000 });
  });

  it('a paused monitor stays unscheduled after an edit', async () => {
    const { id } = await createOk(ada);
    await as(ada).post(`/monitors/${id}/pause`).expect(200);
    await as(ada).patch(`/monitors/${id}`, { intervalSeconds: 300 }).expect(200);
    expect(await schedulers()).toEqual({});
  });

  it('delete removes the scheduler', async () => {
    const { id } = await createOk(ada);
    await as(ada).delete(`/monitors/${id}`).expect(204);
    expect(await schedulers()).toEqual({});
  });

  describe('POST /monitors/:id/check-now', () => {
    it('queues a one-off check (202), deduped within 5 seconds', async () => {
      const { id } = await createOk(ada);

      const res = await as(ada).post(`/monitors/${id}/check-now`).expect(202);
      expect(res.body).toEqual({ queued: true });
      await as(ada).post(`/monitors/${id}/check-now`).expect(202);

      const jobs = (await queuedChecks()).filter((j) => j.id?.startsWith('check-now-'));
      expect(jobs).toHaveLength(1);
      expect(jobs[0]!.id).toMatch(new RegExp(`^check-now-${id}-\\d+$`));
      expect(jobs[0]!.data).toEqual({ monitorId: id });
    });

    it('allows 5 per monitor per minute, then 429', async () => {
      const { id } = await createOk(ada);
      for (let i = 0; i < 5; i++) await as(ada).post(`/monitors/${id}/check-now`).expect(202);
      const res = await as(ada).post(`/monitors/${id}/check-now`).expect(429);
      expect(res.body.message).toMatch(/Too many manual checks/);

      // The limit is per monitor.
      const other = await createOk(ada, { name: 'Other' });
      await as(ada).post(`/monitors/${other.id}/check-now`).expect(202);
    });

    it('returns 409 for a paused monitor and 404 across workspaces', async () => {
      const { id } = await createOk(ada);
      const eve = await registerUser(t, 'Eve');
      await as(eve).post(`/monitors/${id}/check-now`).expect(404);
      await as(ada).post(`/monitors/${id}/pause`).expect(200);
      const res = await as(ada).post(`/monitors/${id}/check-now`).expect(409);
      expect(res.body.message).toBe('Resume the monitor to run a check');
    });
  });
});

describe('SSL scan on create and URL change', () => {
  const sslJobs = async () => {
    const queue = t.app.get<Queue>(getQueueToken(MAINTENANCE_QUEUE));
    const jobs = await queue.getJobs(['waiting', 'delayed', 'prioritized']);
    return jobs.filter((j) => j.name === SSL_SCAN_JOB).map((j) => j.data);
  };

  it('queues a one-off scan for a new https monitor only', async () => {
    const https = await createOk(ada);
    await createOk(ada, { url: 'http://payments.example.com/health' });
    expect(await sslJobs()).toEqual([{ monitorId: https.id }]);
  });

  it('clears the old certificate and scans again when the URL changes', async () => {
    const m = await createOk(ada);
    await t.dataSource
      .getRepository(Monitor)
      .update(m.id, { sslExpiresAt: new Date('2027-01-01T00:00:00Z'), sslAlertedThreshold: 14 });

    // Other edits keep it and queue nothing new.
    const renamed = await as(ada).patch(`/monitors/${m.id}`, { name: 'Renamed' }).expect(200);
    expect(renamed.body.sslExpiresAt).toBe('2027-01-01T00:00:00.000Z');
    expect(await sslJobs()).toHaveLength(1);

    const moved = await as(ada)
      .patch(`/monitors/${m.id}`, { url: 'https://api.example.com/health' })
      .expect(200);
    expect(moved.body.sslExpiresAt).toBeNull();
    const row = await t.dataSource.getRepository(Monitor).findOneByOrFail({ id: m.id });
    expect(row.sslAlertedThreshold).toBeNull();
    expect(await sslJobs()).toEqual([{ monitorId: m.id }, { monitorId: m.id }]);
  });
});
