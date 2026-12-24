import {
  CheckResult,
  IncidentSeverity,
  IncidentStatus,
  MonitorStatus,
  type PublicStatusDto,
} from '@pulsewatch/shared';
import type Redis from 'ioredis';
import { Incident, Monitor, MonitorCheck } from '../database/entities';
import { REDIS } from '../redis/redis.module';
import { createTestApp, registerUser, type Session, type TestApp } from '../test/app';
import { statusCacheKey } from './status-page-cache';

let t: TestApp;
let ada: Session;
let redis: Redis;

const DAY = 86_400_000;
const as = (s: Session) => ({
  post: (url: string, body: object) =>
    t.http().post(`/api${url}`).set('Cookie', s.cookie).send(body),
  patch: (url: string, body: object) =>
    t.http().patch(`/api${url}`).set('Cookie', s.cookie).send(body),
});

/** Anonymous request, after dropping any cached copy so the database is read. */
async function fetchStatus(slug: string) {
  await redis.del(statusCacheKey(slug));
  return t.http().get(`/api/public/status/${slug}`);
}

async function createMonitor(s: Session, body: Record<string, unknown>): Promise<string> {
  const res = await as(s)
    .post('/monitors', { url: 'https://payments.example.com/health', ...body })
    .expect(201);
  return res.body.id;
}

async function saveIncident(monitorId: string, workspaceId: string, over: Partial<Incident>) {
  return t.dataSource.getRepository(Incident).save({
    monitorId,
    workspaceId,
    title: 'Payment API is down',
    status: IncidentStatus.RESOLVED,
    severity: IncidentSeverity.MINOR,
    cause: 'Expected 200, got 503 from secret-internal-host',
    startedAt: new Date(Date.now() - 2 * DAY),
    resolvedAt: new Date(Date.now() - 2 * DAY + 600_000),
    durationSeconds: 600,
    ...over,
  });
}

const setStatus = (id: string, status: MonitorStatus) =>
  t.dataSource.getRepository(Monitor).update(id, { status });

beforeAll(async () => {
  t = await createTestApp();
  redis = t.app.get<Redis>(REDIS);
});
beforeEach(async () => {
  await t.reset();
  ada = await registerUser(t, 'Ada');
});
afterAll(() => t?.close());

describe('GET /api/public/status/:slug', () => {
  it('is public and returns the page for a known slug', async () => {
    await createMonitor(ada, { name: 'Payment API' });
    const res = await fetchStatus(ada.workspace.slug);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=30');
    const body = res.body as PublicStatusDto;
    expect(body).toEqual({
      workspace: { name: ada.workspace.name },
      overallStatus: 'OPERATIONAL',
      monitors: [
        { name: 'Payment API', status: 'PENDING', uptime90d: null, daily: expect.any(Array) },
      ],
      activeIncidents: [],
      recentIncidents: [],
    });
  });

  it('404s for an unknown slug, a malformed slug, and a disabled status page', async () => {
    expect((await fetchStatus('nobody-here-zz00')).status).toBe(404);
    expect((await fetchStatus('Not_A_Slug')).status).toBe(404);
    expect((await fetchStatus('a'.repeat(61))).status).toBe(404);

    await as(ada).patch('/workspace', { statusPageEnabled: false }).expect(200);
    const res = await fetchStatus(ada.workspace.slug);
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Status page not found');
  });

  it('never leaks URLs, headers, ids or causes', async () => {
    const id = await createMonitor(ada, {
      name: 'Payment API',
      url: 'https://payments.example.com/private-path?token=abc',
      headers: { Authorization: 'Bearer top-secret-token' },
      expectedBodyContains: 'needle-text',
    });
    const incident = await saveIncident(id, ada.workspace.id, {
      status: IncidentStatus.OPEN,
      resolvedAt: null,
      durationSeconds: null,
    });

    const res = await fetchStatus(ada.workspace.slug);
    const raw = JSON.stringify(res.body);
    for (const secret of [
      'payments.example.com',
      'private-path',
      'top-secret-token',
      'Authorization',
      'needle-text',
      'secret-internal-host',
      id,
      incident.id,
      ada.workspace.id,
      ada.workspace.slug,
      ada.user.email,
    ]) {
      expect(raw).not.toContain(secret);
    }
    expect(Object.keys(res.body.activeIncidents[0]).sort()).toEqual(
      ['durationSeconds', 'resolvedAt', 'severity', 'startedAt', 'status', 'title'].sort(),
    );
  });

  it('leaves out monitors hidden from the status page, and their incidents', async () => {
    const shown = await createMonitor(ada, { name: 'Public API' });
    const hidden = await createMonitor(ada, { name: 'Internal Admin', showOnStatusPage: false });
    await saveIncident(hidden, ada.workspace.id, {
      title: 'Internal Admin is down',
      status: IncidentStatus.OPEN,
      resolvedAt: null,
      durationSeconds: null,
    });
    await setStatus(hidden, MonitorStatus.DOWN);
    await setStatus(shown, MonitorStatus.UP);

    const body = (await fetchStatus(ada.workspace.slug)).body as PublicStatusDto;
    expect(body.monitors.map((m) => m.name)).toEqual(['Public API']);
    expect(body.activeIncidents).toEqual([]);
    expect(body.overallStatus).toBe('OPERATIONAL');
    expect(JSON.stringify(body)).not.toContain('Internal Admin');
  });

  it('only shows its own workspace', async () => {
    const bob = await registerUser(t, 'Bob');
    await createMonitor(bob, { name: 'Bob API' });
    await createMonitor(ada, { name: 'Ada API' });
    const body = (await fetchStatus(ada.workspace.slug)).body as PublicStatusDto;
    expect(body.monitors.map((m) => m.name)).toEqual(['Ada API']);
  });

  it('derives the overall status from monitors that are not paused', async () => {
    const a = await createMonitor(ada, { name: 'A' });
    const b = await createMonitor(ada, { name: 'B' });
    const c = await createMonitor(ada, { name: 'C' });
    const overall = async () =>
      ((await fetchStatus(ada.workspace.slug)).body as PublicStatusDto).overallStatus;

    await setStatus(a, MonitorStatus.UP);
    await setStatus(b, MonitorStatus.UP);
    await setStatus(c, MonitorStatus.PAUSED);
    expect(await overall()).toBe('OPERATIONAL');

    await setStatus(a, MonitorStatus.DOWN);
    expect(await overall()).toBe('DEGRADED');

    await setStatus(b, MonitorStatus.DOWN);
    expect(await overall()).toBe('OUTAGE'); // C is paused, so every active monitor is down
  });

  it('returns 90 UTC days of uptime ending today, plus 90-day uptime', async () => {
    const id = await createMonitor(ada, { name: 'Payment API' });
    const now = Date.now();
    const todayStart = Math.floor(now / DAY) * DAY;
    const checks = (at: number, results: CheckResult[]) =>
      results.map((result) => ({
        monitorId: id,
        result,
        httpStatus: result === CheckResult.SUCCESS ? 200 : 503,
        responseTimeMs: 100,
        checkedAt: new Date(at),
      }));
    await t.dataSource.getRepository(MonitorCheck).save([
      // Today: 3 of 4 succeed.
      ...checks(Math.max(todayStart, now - 60_000), [
        CheckResult.SUCCESS,
        CheckResult.SUCCESS,
        CheckResult.SUCCESS,
        CheckResult.FAILURE,
      ]),
      // 10 days ago: 1 of 1.
      ...checks(todayStart - 10 * DAY + 3_600_000, [CheckResult.SUCCESS]),
      // 100 days ago: outside the window.
      ...checks(todayStart - 100 * DAY, [CheckResult.FAILURE]),
    ]);

    const [monitor] = ((await fetchStatus(ada.workspace.slug)).body as PublicStatusDto).monitors;
    expect(monitor!.daily).toHaveLength(90);
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    expect(monitor!.daily[0]!.date).toBe(iso(todayStart - 89 * DAY));
    expect(monitor!.daily[89]).toEqual({ date: iso(todayStart), uptimePercentage: 75 });
    expect(monitor!.daily[79]).toEqual({ date: iso(todayStart - 10 * DAY), uptimePercentage: 100 });
    expect(monitor!.daily[50]).toEqual({
      date: iso(todayStart - 39 * DAY),
      uptimePercentage: null,
    });
    expect(monitor!.uptime90d).toBe(80); // 4 of 5 in the window
  });

  it('lists open incidents first, then incidents resolved in the last 14 days', async () => {
    const id = await createMonitor(ada, { name: 'Payment API' });
    const now = Date.now();
    await saveIncident(id, ada.workspace.id, {
      title: 'open',
      status: IncidentStatus.OPEN,
      severity: IncidentSeverity.MAJOR,
      startedAt: new Date(now - 3_600_000),
      resolvedAt: null,
      durationSeconds: null,
    });
    await saveIncident(id, ada.workspace.id, {
      title: 'resolved 1 day ago',
      startedAt: new Date(now - DAY - 600_000),
      resolvedAt: new Date(now - DAY),
    });
    await saveIncident(id, ada.workspace.id, {
      title: 'long outage, resolved 13 days ago',
      startedAt: new Date(now - 20 * DAY),
      resolvedAt: new Date(now - 13 * DAY),
    });
    await saveIncident(id, ada.workspace.id, {
      title: 'resolved 15 days ago',
      startedAt: new Date(now - 15 * DAY - 600_000),
      resolvedAt: new Date(now - 15 * DAY),
    });

    const body = (await fetchStatus(ada.workspace.slug)).body as PublicStatusDto;
    expect(body.activeIncidents).toEqual([
      {
        title: 'open',
        status: 'OPEN',
        severity: 'MAJOR',
        startedAt: new Date(now - 3_600_000).toISOString(),
        resolvedAt: null,
        durationSeconds: null,
      },
    ]);
    expect(body.recentIncidents.map((i) => i.title)).toEqual([
      'resolved 1 day ago',
      'long outage, resolved 13 days ago',
    ]);
  });

  describe('cache', () => {
    it('serves a cached copy for 30 s', async () => {
      const id = await createMonitor(ada, { name: 'Before' });
      await fetchStatus(ada.workspace.slug); // fills the cache
      expect(await redis.ttl(statusCacheKey(ada.workspace.slug))).toBeGreaterThan(25);

      await t.dataSource.getRepository(Monitor).update(id, { name: 'After' });
      const cached = await t.http().get(`/api/public/status/${ada.workspace.slug}`).expect(200);
      expect(cached.body.monitors[0].name).toBe('Before');

      const fresh = await fetchStatus(ada.workspace.slug);
      expect(fresh.body.monitors[0].name).toBe('After');
    });

    it('caches "not found" too', async () => {
      await fetchStatus('ghost-ab12');
      expect(await redis.get(statusCacheKey('ghost-ab12'))).toBe('null');
      await t.http().get('/api/public/status/ghost-ab12').expect(404);
    });

    it('is cleared when the workspace is renamed or its status page is toggled', async () => {
      const slug = ada.workspace.slug;
      await fetchStatus(slug);
      await as(ada).patch('/workspace', { name: 'Ada Labs' }).expect(200);
      const renamed = await t.http().get(`/api/public/status/${slug}`).expect(200);
      expect(renamed.body.workspace.name).toBe('Ada Labs');

      await as(ada).patch('/workspace', { statusPageEnabled: false }).expect(200);
      await t.http().get(`/api/public/status/${slug}`).expect(404);

      await as(ada).patch('/workspace', { statusPageEnabled: true }).expect(200);
      await t.http().get(`/api/public/status/${slug}`).expect(200);
    });
  });
});
