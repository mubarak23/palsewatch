import { CheckErrorType, CheckResult, IncidentStatus, MonitorStatus } from '@pulsewatch/shared';
import type { Job } from 'bullmq';
import type Redis from 'ioredis';
import {
  Incident,
  IncidentEvent,
  Monitor,
  MonitorCheck,
  User,
  Workspace,
} from '../database/entities';
import { MonitorSchedulerService } from '../monitors/monitor-scheduler.service';
import type { CheckJobData } from '../queues/queues.constants';
import { EventPublisher } from '../realtime/event-publisher.service';
import { REDIS } from '../redis/redis.module';
import { createTestWorker, type TestWorker } from '../test/worker';
import { CheckProcessor } from './check.processor';
import type { CheckOutcome } from './safe-http/client';

let w: TestWorker;
let processor: CheckProcessor;
let scheduler: MonitorSchedulerService;

const ok = (over: Partial<CheckOutcome> = {}): CheckOutcome => ({
  result: CheckResult.SUCCESS,
  httpStatus: 200,
  responseTimeMs: 120,
  errorType: null,
  errorMessage: null,
  ...over,
});
const failed = (over: Partial<CheckOutcome> = {}): CheckOutcome => ({
  result: CheckResult.FAILURE,
  httpStatus: 503,
  responseTimeMs: 80,
  errorType: CheckErrorType.UNEXPECTED_STATUS,
  errorMessage: 'Expected 200, got 503',
  diagnostics: { resolvedIp: '93.184.216.34', redirectChain: [], bodySnippet: 'down' },
  ...over,
});

const job = (monitorId: string) => ({ data: { monitorId } }) as Job<CheckJobData>;

async function createMonitor(over: Partial<Monitor> = {}): Promise<Monitor> {
  const user = await w.dataSource
    .getRepository(User)
    .save({ name: 'Ada', email: `ada-${Math.random()}@example.com`, passwordHash: 'x' });
  const workspace = await w.dataSource
    .getRepository(Workspace)
    .save({ name: 'WS', slug: `ws-${Math.random().toString(36).slice(2, 8)}`, ownerId: user.id });
  return w.dataSource.getRepository(Monitor).save({
    workspaceId: workspace.id,
    name: 'Payment API',
    url: 'https://payments.example.com/health',
    ...over,
  });
}

const reload = (id: string) => w.dataSource.getRepository(Monitor).findOneByOrFail({ id });
const checksOf = (monitorId: string) =>
  w.dataSource
    .getRepository(MonitorCheck)
    .find({ where: { monitorId }, order: { checkedAt: 'ASC' } });

beforeAll(async () => {
  w = await createTestWorker();
  processor = w.moduleRef.get(CheckProcessor);
  scheduler = w.moduleRef.get(MonitorSchedulerService);
});
beforeEach(() => w.reset());
afterAll(() => w?.close());

describe('CheckProcessor', () => {
  it('records a successful check and marks a PENDING monitor UP', async () => {
    const m = await createMonitor({ expectedBodyContains: 'ok', headers: { 'X-Key': 'k' } });
    w.http.check.mockResolvedValue(ok());

    const result = await processor.process(job(m.id));

    expect(w.http.check).toHaveBeenCalledWith({
      url: m.url,
      method: 'GET',
      timeoutMs: 10000,
      expectedStatus: 200,
      expectedBodyContains: 'ok',
      requestBody: null,
      headers: { 'X-Key': 'k' },
    });
    expect(result).toMatchObject({
      outcome: 'recorded',
      result: 'SUCCESS',
      statusChange: { from: 'PENDING', to: 'UP' },
      stale: false,
    });
    const [check] = await checksOf(m.id);
    expect(check).toMatchObject({
      result: 'SUCCESS',
      httpStatus: 200,
      responseTimeMs: 120,
      diagnostics: null,
    });
    expect(await reload(m.id)).toMatchObject({
      status: MonitorStatus.UP,
      lastResponseTimeMs: 120,
      lastHttpStatus: 200,
      lastCheckedAt: check!.checkedAt,
      consecutiveSuccesses: 1,
      consecutiveFailures: 0,
    });
  });

  it('passes the request body of a POST monitor to the HTTP client', async () => {
    const m = await createMonitor({ method: 'POST', requestBody: '{"ping":true}' });
    w.http.check.mockResolvedValue(ok());
    await processor.process(job(m.id));
    expect(w.http.check).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST', requestBody: '{"ping":true}' }),
    );
  });

  it('stores diagnostics on failures and flips UP → DOWN after 2 failures', async () => {
    const m = await createMonitor({ status: MonitorStatus.UP });
    w.http.check.mockResolvedValue(failed());

    await processor.process(job(m.id));
    let monitor = await reload(m.id);
    expect(monitor).toMatchObject({ status: 'UP', consecutiveFailures: 1 });
    expect(monitor.firstFailureAt).not.toBeNull();
    const firstFailureAt = monitor.firstFailureAt;

    const second = await processor.process(job(m.id));
    expect(second).toMatchObject({ statusChange: { from: 'UP', to: 'DOWN' } });
    monitor = await reload(m.id);
    expect(monitor).toMatchObject({ status: 'DOWN', consecutiveFailures: 2, lastHttpStatus: 503 });
    expect(monitor.firstFailureAt).toEqual(firstFailureAt);

    const checks = await checksOf(m.id);
    expect(checks).toHaveLength(2);
    expect(checks[0]).toMatchObject({
      result: 'FAILURE',
      errorType: 'UNEXPECTED_STATUS',
      errorMessage: 'Expected 200, got 503',
      diagnostics: { resolvedIp: '93.184.216.34', redirectChain: [], bodySnippet: 'down' },
    });
  });

  it('a DOWN monitor without an incident (Phase 3 data) goes UP on its next success', async () => {
    const m = await createMonitor({
      status: MonitorStatus.DOWN,
      consecutiveFailures: 3,
      firstFailureAt: new Date(Date.now() - 600_000),
    });
    w.http.check.mockResolvedValue(ok());
    const result = await processor.process(job(m.id));
    expect(result).toMatchObject({ statusChange: { from: 'DOWN', to: 'UP' }, transition: null });
    expect(await reload(m.id)).toMatchObject({
      status: 'UP',
      consecutiveSuccesses: 1,
      firstFailureAt: null,
    });
  });

  it('skips a paused monitor without checking and drops its scheduler', async () => {
    const m = await createMonitor({ status: MonitorStatus.PAUSED });
    await scheduler.upsert(m);

    expect(await processor.process(job(m.id))).toEqual({ outcome: 'skipped', reason: 'paused' });
    expect(w.http.check).not.toHaveBeenCalled();
    expect((await scheduler.list()).has(m.id)).toBe(false);
    expect(await checksOf(m.id)).toEqual([]);
  });

  it('drops the scheduler of a deleted monitor', async () => {
    const id = '7b0d7a52-1f3c-4a8e-9a55-222222222222';
    await scheduler.upsert({ id, intervalSeconds: 60 });
    expect(await processor.process(job(id))).toEqual({ outcome: 'skipped', reason: 'missing' });
    expect((await scheduler.list()).has(id)).toBe(false);
  });

  it('discards the result if the monitor was paused while the request was in flight', async () => {
    const m = await createMonitor({ status: MonitorStatus.UP });
    w.http.check.mockImplementation(async () => {
      await w.dataSource.getRepository(Monitor).update(m.id, { status: MonitorStatus.PAUSED });
      return ok();
    });
    expect(await processor.process(job(m.id))).toEqual({ outcome: 'skipped', reason: 'paused' });
    expect(await checksOf(m.id)).toEqual([]);
    expect((await reload(m.id)).status).toBe('PAUSED');
  });

  it('discards the result if the monitor was deleted while the request was in flight', async () => {
    const m = await createMonitor();
    w.http.check.mockImplementation(async () => {
      await w.dataSource.getRepository(Monitor).delete(m.id);
      return ok();
    });
    expect(await processor.process(job(m.id))).toEqual({ outcome: 'skipped', reason: 'missing' });
  });

  it('keeps an out-of-order (older) result without moving lastCheckedAt backwards', async () => {
    const newer = new Date(Date.now() + 60_000);
    const m = await createMonitor({
      status: MonitorStatus.UP,
      lastCheckedAt: newer,
      lastResponseTimeMs: 99,
      consecutiveSuccesses: 5,
    });
    w.http.check.mockResolvedValue(failed());

    expect(await processor.process(job(m.id))).toMatchObject({
      outcome: 'recorded',
      stale: true,
      statusChange: null,
    });
    expect(await checksOf(m.id)).toHaveLength(1);
    expect(await reload(m.id)).toMatchObject({
      lastCheckedAt: newer,
      lastResponseTimeMs: 99,
      consecutiveSuccesses: 5,
      consecutiveFailures: 0,
    });
  });

  it('serializes concurrent results for one monitor (row lock, no lost update)', async () => {
    const m = await createMonitor({ status: MonitorStatus.UP });
    w.http.check.mockResolvedValue(failed());
    const results = await Promise.all([processor.process(job(m.id)), processor.process(job(m.id))]);
    expect(await checksOf(m.id)).toHaveLength(2);

    // Either both results applied in order, or the older one landed second and was stale.
    const monitor = await reload(m.id);
    const stale = results.filter((r) => r.outcome === 'recorded' && r.stale).length;
    expect(monitor.consecutiveFailures).toBe(2 - stale);
    expect(monitor.status).toBe(stale ? 'UP' : 'DOWN');
  });
});

const incidentsOf = (monitorId: string) =>
  w.dataSource.getRepository(Incident).find({ where: { monitorId }, order: { startedAt: 'ASC' } });
const eventsOf = (incidentId: string) =>
  w.dataSource
    .getRepository(IncidentEvent)
    .find({ where: { incidentId }, order: { createdAt: 'ASC', eventType: 'ASC' } });

describe('incidents (spec §9, thresholds 2/2)', () => {
  it('F,F opens one incident started at the first failure, caused by its error', async () => {
    const m = await createMonitor({ status: MonitorStatus.UP });
    w.http.check.mockResolvedValueOnce(failed({ errorMessage: 'first: connection refused' }));
    expect(await processor.process(job(m.id))).toMatchObject({ transition: null });
    w.http.check.mockResolvedValueOnce(failed({ errorMessage: 'second: timeout' }));
    const second = await processor.process(job(m.id));

    const [incident, ...more] = await incidentsOf(m.id);
    expect(more).toHaveLength(0);
    const [first, last] = await checksOf(m.id);
    expect(incident).toMatchObject({
      workspaceId: m.workspaceId,
      title: 'Payment API is down',
      status: IncidentStatus.OPEN,
      severity: 'MINOR',
      cause: 'first: connection refused',
      startedAt: first!.checkedAt,
      resolvedAt: null,
      durationSeconds: null,
    });
    expect(second).toMatchObject({
      statusChange: { from: 'UP', to: 'DOWN' },
      transition: { type: 'OPENED', incidentId: incident!.id, durationSeconds: null },
    });
    expect(
      (await eventsOf(incident!.id)).map((e) => [e.eventType, e.message, e.createdAt]),
    ).toEqual([
      ['CHECK_FAILED', 'first: connection refused', first!.checkedAt],
      ['FAILURE_CONFIRMED', '2 consecutive failed checks', last!.checkedAt],
      ['INCIDENT_OPENED', 'Incident opened: first: connection refused', last!.checkedAt],
    ]);
  });

  it('more failures add nothing; S,S resolves at the second success with its duration', async () => {
    const m = await createMonitor({ status: MonitorStatus.UP });
    w.http.check.mockResolvedValue(failed());
    for (let i = 0; i < 4; i++) await processor.process(job(m.id));
    w.http.check.mockResolvedValue(ok());
    const s1 = await processor.process(job(m.id));
    const s2 = await processor.process(job(m.id));

    const [incident, ...more] = await incidentsOf(m.id);
    expect(more).toHaveLength(0);
    const checks = await checksOf(m.id);
    const resolvedAt = checks.at(-1)!.checkedAt;
    expect(incident).toMatchObject({
      status: IncidentStatus.RESOLVED,
      resolvedAt,
      durationSeconds: Math.round((resolvedAt.getTime() - checks[0]!.checkedAt.getTime()) / 1000),
    });
    expect(s1).toMatchObject({ transition: null, statusChange: null });
    expect(s2).toMatchObject({
      statusChange: { from: 'DOWN', to: 'UP' },
      transition: { type: 'RESOLVED', incidentId: incident!.id },
    });
    expect((await eventsOf(incident!.id)).map((e) => e.eventType)).toEqual([
      'CHECK_FAILED',
      'FAILURE_CONFIRMED',
      'INCIDENT_OPENED',
      'SERVICE_RECOVERED',
      'INCIDENT_RESOLVED',
    ]);
    expect(await reload(m.id)).toMatchObject({ status: 'UP', consecutiveSuccesses: 2 });
  });

  describe('live events (published after commit)', () => {
    let publish: jest.SpyInstance;
    beforeEach(() => {
      publish = jest.spyOn(w.moduleRef.get(EventPublisher), 'publish');
    });
    afterEach(() => publish.mockRestore());
    const published = () =>
      publish.mock.calls.map(
        ([ws, event, data]) => ({ ws, event, data }) as Record<string, unknown>,
      );

    it('publishes monitor.checked for every recorded check', async () => {
      const m = await createMonitor({ status: MonitorStatus.UP });
      w.http.check.mockResolvedValue(ok({ responseTimeMs: 140 }));
      await processor.process(job(m.id));
      const [check] = await checksOf(m.id);
      expect(published()).toEqual([
        {
          ws: m.workspaceId,
          event: 'monitor.checked',
          data: {
            monitorId: m.id,
            result: 'SUCCESS',
            httpStatus: 200,
            responseTimeMs: 140,
            checkedAt: check!.checkedAt.toISOString(),
            status: 'UP',
          },
        },
      ]);
    });

    it('publishes the check, status change and opened incident in that order', async () => {
      const m = await createMonitor({ status: MonitorStatus.UP });
      w.http.check.mockResolvedValue(failed());
      await processor.process(job(m.id));
      publish.mockClear();
      await processor.process(job(m.id));

      const [incident] = await incidentsOf(m.id);
      expect(published().map((p) => p.event)).toEqual([
        'monitor.checked',
        'monitor.status_changed',
        'incident.opened',
      ]);
      expect(published()[0]!.data).toMatchObject({ result: 'FAILURE', status: 'DOWN' });
      expect(published()[1]!.data).toEqual({ monitorId: m.id, from: 'UP', to: 'DOWN' });
      expect(published()[2]!.data).toEqual({
        incidentId: incident!.id,
        monitorId: m.id,
        title: incident!.title,
      });
    });

    it('publishes incident.resolved with its duration on recovery', async () => {
      const m = await createMonitor({ status: MonitorStatus.UP });
      w.http.check.mockResolvedValue(failed());
      await processor.process(job(m.id));
      await processor.process(job(m.id));
      w.http.check.mockResolvedValue(ok());
      await processor.process(job(m.id));
      publish.mockClear();
      await processor.process(job(m.id));

      const [incident] = await incidentsOf(m.id);
      expect(published().map((p) => [p.event, p.data])).toEqual([
        ['monitor.checked', expect.objectContaining({ status: 'UP' })],
        ['monitor.status_changed', { monitorId: m.id, from: 'DOWN', to: 'UP' }],
        [
          'incident.resolved',
          { incidentId: incident!.id, monitorId: m.id, durationSeconds: incident!.durationSeconds },
        ],
      ]);
    });

    it('publishes nothing for a stale or skipped check', async () => {
      const m = await createMonitor({
        status: MonitorStatus.UP,
        lastCheckedAt: new Date(Date.now() + 60_000),
      });
      w.http.check.mockResolvedValue(ok());
      expect(await processor.process(job(m.id))).toMatchObject({ stale: true });
      const paused = await createMonitor({ status: MonitorStatus.PAUSED });
      await processor.process(job(paused.id));
      expect(publish).not.toHaveBeenCalled();
    });

    it('a Redis failure while publishing does not fail the check', async () => {
      const m = await createMonitor({ status: MonitorStatus.UP });
      const spy = jest
        .spyOn(w.moduleRef.get<Redis>(REDIS), 'publish')
        .mockRejectedValue(new Error('Redis down'));
      w.http.check.mockResolvedValue(ok());
      try {
        expect(await processor.process(job(m.id))).toMatchObject({ outcome: 'recorded' });
        expect(await checksOf(m.id)).toHaveLength(1);
      } finally {
        spy.mockRestore();
      }
    });
  });

  it('escalates to MAJOR on a failure more than 15 minutes after the start', async () => {
    const m = await createMonitor({ status: MonitorStatus.UP });
    w.http.check.mockResolvedValue(failed());
    await processor.process(job(m.id));
    await processor.process(job(m.id));
    const [incident] = await incidentsOf(m.id);
    await w.dataSource
      .getRepository(Incident)
      .update(incident!.id, { startedAt: new Date(Date.now() - 16 * 60_000) });
    await processor.process(job(m.id));
    expect((await incidentsOf(m.id))[0]).toMatchObject({ severity: 'MAJOR', status: 'OPEN' });
  });

  it('a DOWN monitor without an incident (Phase 3 data) opens one on its next failure', async () => {
    const firstFailureAt = new Date(Date.now() - 10 * 60_000);
    const m = await createMonitor({
      status: MonitorStatus.DOWN,
      consecutiveFailures: 5,
      firstFailureAt,
    });
    w.http.check.mockResolvedValue(failed());
    const result = await processor.process(job(m.id));
    expect(result).toMatchObject({ statusChange: null, transition: { type: 'OPENED' } });
    expect((await incidentsOf(m.id))[0]).toMatchObject({
      status: 'OPEN',
      startedAt: firstFailureAt,
    });
  });

  it('never opens two incidents for one monitor under concurrent failures', async () => {
    const m = await createMonitor({
      status: MonitorStatus.UP,
      consecutiveFailures: 1,
      firstFailureAt: new Date(),
    });
    w.http.check.mockResolvedValue(failed());
    await Promise.all(Array.from({ length: 5 }, () => processor.process(job(m.id))));
    expect(await incidentsOf(m.id)).toHaveLength(1);
  });
});

describe('worker-side SSRF check (DNS changed after creation)', () => {
  let real: TestWorker;
  beforeAll(async () => {
    real = await createTestWorker({ realHttp: true });
  });
  afterAll(() => real?.close());

  it('records BLOCKED_TARGET when the hostname now resolves to 127.0.0.1', async () => {
    // Created while public; FAKE_DNS now maps rebound.example.com → 127.0.0.1.
    const user = await real.dataSource
      .getRepository(User)
      .save({ name: 'Ada', email: 'ada@example.com', passwordHash: 'x' });
    const ws = await real.dataSource
      .getRepository(Workspace)
      .save({ name: 'WS', slug: 'ws-rebound', ownerId: user.id });
    const m = await real.dataSource.getRepository(Monitor).save({
      workspaceId: ws.id,
      name: 'Rebound',
      url: 'https://rebound.example.com/health',
      status: MonitorStatus.UP,
    });

    const result = await real.moduleRef.get(CheckProcessor).process(job(m.id));

    expect(result).toMatchObject({ outcome: 'recorded', result: 'FAILURE' });
    const [check] = await real.dataSource.getRepository(MonitorCheck).findBy({ monitorId: m.id });
    expect(check).toMatchObject({
      result: 'FAILURE',
      httpStatus: null,
      errorType: 'BLOCKED_TARGET',
      errorMessage: 'Target address is not allowed',
    });
  });
});
