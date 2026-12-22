import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  AlertChannelType,
  AlertEvent,
  CheckErrorType,
  CheckResult,
  DeliveryStatus,
  IncidentStatus,
  MonitorStatus,
} from '@pulsewatch/shared';
import type { Job, Queue } from 'bullmq';
import { getQueueToken } from '@nestjs/bullmq';
import { getEnv } from '../config/env';
import {
  AlertChannel,
  AlertDelivery,
  Incident,
  IncidentEvent,
  Monitor,
  User,
  Workspace,
} from '../database/entities';
import { MaintenanceService, STALE_DELIVERY_MS } from '../maintenance/maintenance.service';
import { CheckProcessor } from '../monitoring/check.processor';
import { checkTarget } from '../monitoring/safe-http/guard';
import { TargetGuardService } from '../monitoring/safe-http/target-guard.service';
import { type DeliverJobData, NOTIFICATIONS_QUEUE } from '../queues/queues.constants';
import { createTestWorker, type TestWorker } from '../test/worker';
import { NotificationProcessor } from './notification.processor';

// ---------- local webhook receiver ----------

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
}
let server: Server;
let port: number;
let received: Received[] = [];
let respondWith = 200;

const hook = (path = '/hook') => `https://receiver.example.com:${port}${path}`;

// ---------- harness ----------

let w: TestWorker;
let processor: NotificationProcessor;
let queue: Queue<DeliverJobData>;

/** Lets the guard reach the local receiver under a public-looking https name. */
const testGuard = {
  check: (url: string) => {
    const u = new URL(url);
    if (u.hostname !== 'receiver.example.com') return checkTarget(url, { allowPrivate: false });
    // The receiver is plain http on localhost; rewrite the scheme but keep the guard's rules.
    return checkTarget(`http://127.0.0.1:${u.port}${u.pathname}`, {
      allowPrivate: true,
      allowedPorts: new Set([String(port)]),
    });
  },
};

async function workspace(): Promise<{ workspaceId: string; monitor: Monitor }> {
  const user = await w.dataSource
    .getRepository(User)
    .save({ name: 'Ada', email: `ada-${Math.random()}@example.com`, passwordHash: 'x' });
  const ws = await w.dataSource
    .getRepository(Workspace)
    .save({ name: 'WS', slug: `ws-${Math.random().toString(36).slice(2, 8)}`, ownerId: user.id });
  const monitor = await w.dataSource.getRepository(Monitor).save({
    workspaceId: ws.id,
    name: 'Payment API',
    url: 'https://payments.example.com/health',
    status: MonitorStatus.UP,
  });
  return { workspaceId: ws.id, monitor };
}

const channel = (workspaceId: string, over: Partial<AlertChannel> = {}) =>
  w.dataSource.getRepository(AlertChannel).save({
    workspaceId,
    type: AlertChannelType.WEBHOOK,
    name: 'Ops hook',
    destination: hook(),
    ...over,
  });

const openIncident = (m: Monitor) =>
  w.dataSource.getRepository(Incident).save({
    monitorId: m.id,
    workspaceId: m.workspaceId,
    title: 'Payment API is down',
    status: IncidentStatus.OPEN,
    cause: 'Expected 200, got 503',
    startedAt: new Date(Date.now() - 60_000),
  });

const pendingDelivery = (channelId: string, over: Partial<AlertDelivery> = {}) =>
  w.dataSource.getRepository(AlertDelivery).save({
    channelId,
    event: AlertEvent.MONITOR_DOWN,
    status: DeliveryStatus.PENDING,
    attempts: 0,
    ...over,
  });

/** A fake job for calling the processor directly. */
const job = (deliveryId: string, attemptsMade = 0) =>
  ({ data: { deliveryId }, attemptsMade, opts: { attempts: 5 } }) as Job<DeliverJobData>;

const reloadDelivery = (id: string) =>
  w.dataSource.getRepository(AlertDelivery).findOneByOrFail({ id });
const timeline = (incidentId: string) =>
  w.dataSource
    .getRepository(IncidentEvent)
    .find({ where: { incidentId }, order: { createdAt: 'ASC' } });

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.writeHead(respondWith, { 'content-type': 'text/plain' }).end(`status ${respondWith}`);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;

  w = await createTestWorker({
    override: (b) => b.overrideProvider(TargetGuardService).useValue(testGuard),
  });
  processor = w.moduleRef.get(NotificationProcessor);
  queue = w.moduleRef.get(getQueueToken(NOTIFICATIONS_QUEUE));
});
beforeEach(async () => {
  await w.reset();
  received = [];
  respondWith = 200;
});
afterAll(async () => {
  await w?.close();
  await new Promise((r) => server?.close(r));
});

describe('NotificationProcessor: webhooks', () => {
  it('POSTs the signed payload and records SENT, the channel status and ALERT_DISPATCHED', async () => {
    const { workspaceId, monitor } = await workspace();
    const c = await channel(workspaceId);
    const incident = await openIncident(monitor);
    const d = await pendingDelivery(c.id, { incidentId: incident.id });

    expect(await processor.process(job(d.id))).toEqual({ outcome: 'sent', attempt: 1 });

    expect(received).toHaveLength(1);
    const [{ headers, body }] = received as [Received];
    expect(headers).toMatchObject({
      'content-type': 'application/json',
      'x-pulsewatch-event': 'MONITOR_DOWN',
      'x-pulsewatch-delivery': d.id,
      'user-agent': expect.stringContaining('PulseWatch'),
    });
    const secret = getEnv().WEBHOOK_SIGNING_SECRET;
    expect(headers['x-pulsewatch-signature']).toBe(
      `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
    );
    expect(JSON.parse(body)).toMatchObject({
      event: 'MONITOR_DOWN',
      monitor: { id: monitor.id, name: 'Payment API', url: monitor.url },
      incident: { id: incident.id, title: 'Payment API is down', resolvedAt: null },
    });
    expect(JSON.parse(body).test).toBeUndefined();

    expect(await reloadDelivery(d.id)).toMatchObject({
      status: DeliveryStatus.SENT,
      attempts: 1,
      responseCode: 200,
      error: null,
      deliveredAt: expect.any(Date),
    });
    expect(
      await w.dataSource.getRepository(AlertChannel).findOneByOrFail({ id: c.id }),
    ).toMatchObject({ lastDeliveryStatus: DeliveryStatus.SENT, lastDeliveryAt: expect.any(Date) });
    expect(await timeline(incident.id)).toEqual([
      expect.objectContaining({
        eventType: 'ALERT_DISPATCHED',
        message: 'Down alert sent to Ops hook',
        metadata: expect.objectContaining({ channelId: c.id, attempt: 1, deliveryId: d.id }),
      }),
    ]);
  });

  it('a failed attempt keeps it PENDING with the error and throws so BullMQ retries', async () => {
    const { workspaceId, monitor } = await workspace();
    const c = await channel(workspaceId);
    const d = await pendingDelivery(c.id, { incidentId: (await openIncident(monitor)).id });
    respondWith = 500;

    await expect(processor.process(job(d.id, 1))).rejects.toThrow('HTTP 500: status 500');
    expect(await reloadDelivery(d.id)).toMatchObject({
      status: DeliveryStatus.PENDING,
      attempts: 2,
      responseCode: 500,
      error: 'HTTP 500: status 500',
    });
  });

  it('a redirect is a failure (not followed)', async () => {
    const { workspaceId } = await workspace();
    const c = await channel(workspaceId);
    const d = await pendingDelivery(c.id, { isTest: true });
    respondWith = 302;
    await expect(processor.process(job(d.id))).rejects.toThrow(
      /HTTP 302 \(redirects are not followed\)/,
    );
  });

  it('a blocked target fails at once, without retries', async () => {
    const { workspaceId } = await workspace();
    // Not the receiver: a private address the guard rejects.
    const c = await channel(workspaceId, { destination: 'https://127.0.0.1/hook' });
    const d = await pendingDelivery(c.id, { isTest: true });

    expect(await processor.process(job(d.id))).toMatchObject({ outcome: 'failed', attempt: 1 });
    expect(await reloadDelivery(d.id)).toMatchObject({
      status: DeliveryStatus.FAILED,
      error: 'Target address is not allowed',
    });
    expect(received).toHaveLength(0);
  });

  it('drops alerts for channels disabled or unsubscribed since; test sends always go', async () => {
    const { workspaceId, monitor } = await workspace();
    const incidentId = (await openIncident(monitor)).id;
    const disabled = await channel(workspaceId, { enabled: false });
    const unsubscribed = await channel(workspaceId, { events: [AlertEvent.MONITOR_RECOVERED] });
    const d1 = await pendingDelivery(disabled.id, { incidentId });
    const d2 = await pendingDelivery(unsubscribed.id, { incidentId });
    const t = await pendingDelivery(disabled.id, { isTest: true });

    expect(await processor.process(job(d1.id))).toEqual({
      outcome: 'skipped',
      reason: 'unsubscribed',
    });
    expect(await processor.process(job(d2.id))).toEqual({
      outcome: 'skipped',
      reason: 'unsubscribed',
    });
    expect(await w.dataSource.getRepository(AlertDelivery).countBy({ isTest: false })).toBe(0);

    expect(await processor.process(job(t.id))).toEqual({ outcome: 'sent', attempt: 1 });
    expect(JSON.parse(received[0]!.body)).toMatchObject({
      test: true,
      monitor: { name: 'Example monitor' },
    });
  });

  it('is idempotent: an already-sent delivery is not sent again', async () => {
    const { workspaceId } = await workspace();
    const c = await channel(workspaceId);
    const d = await pendingDelivery(c.id, { isTest: true });
    await processor.process(job(d.id));
    expect(await processor.process(job(d.id))).toEqual({ outcome: 'skipped', reason: 'done' });
    expect(received).toHaveLength(1);
  });
});

describe('NotificationProcessor: email', () => {
  it('without RESEND_API_KEY logs to the console and counts as sent', async () => {
    expect(getEnv().RESEND_API_KEY).toBeUndefined();
    const { workspaceId, monitor } = await workspace();
    const c = await channel(workspaceId, {
      type: AlertChannelType.EMAIL,
      name: 'On-call',
      destination: 'oncall@example.com',
    });
    const incident = await openIncident(monitor);
    const d = await pendingDelivery(c.id, { incidentId: incident.id });

    expect(await processor.process(job(d.id))).toEqual({ outcome: 'sent', attempt: 1 });
    expect(await reloadDelivery(d.id)).toMatchObject({ status: 'SENT', responseCode: null });
    expect((await timeline(incident.id))[0]).toMatchObject({
      eventType: 'ALERT_DISPATCHED',
      message: 'Down alert sent to On-call',
    });
  });
});

describe('alerts from incident transitions', () => {
  const failed = {
    result: CheckResult.FAILURE,
    httpStatus: 503,
    responseTimeMs: 80,
    errorType: CheckErrorType.UNEXPECTED_STATUS,
    errorMessage: 'Expected 200, got 503',
  };
  const ok = {
    result: CheckResult.SUCCESS,
    httpStatus: 200,
    responseTimeMs: 50,
    errorType: null,
    errorMessage: null,
  };
  const check = (m: Monitor) =>
    w.moduleRef
      .get(CheckProcessor)
      .process({ data: { monitorId: m.id } } as Job<{ monitorId: string }>);

  it('opening and resolving create one delivery per subscribed, enabled channel and queue them', async () => {
    const { workspaceId, monitor } = await workspace();
    const all = await channel(workspaceId, { name: 'All' });
    const downOnly = await channel(workspaceId, {
      name: 'Down only',
      events: [AlertEvent.MONITOR_DOWN],
    });
    await channel(workspaceId, { name: 'Off', enabled: false });

    w.http.check.mockResolvedValue(failed);
    await check(monitor);
    const opened = await check(monitor);
    expect(opened).toMatchObject({ transition: { type: 'OPENED' } });
    if (opened.outcome !== 'recorded') throw new Error('expected a recorded check');
    expect(opened.deliveryIds).toHaveLength(2);

    w.http.check.mockResolvedValue(ok);
    await check(monitor);
    const resolved = await check(monitor);
    if (resolved.outcome !== 'recorded') throw new Error('expected a recorded check');
    expect(resolved.deliveryIds).toHaveLength(1);

    const rows = await w.dataSource
      .getRepository(AlertDelivery)
      .find({ relations: { channel: true }, order: { createdAt: 'ASC' } });
    expect(rows.map((r) => [r.channel!.name, r.event, r.status, r.isTest])).toEqual(
      expect.arrayContaining([
        ['All', 'MONITOR_DOWN', 'PENDING', false],
        ['Down only', 'MONITOR_DOWN', 'PENDING', false],
        ['All', 'MONITOR_RECOVERED', 'PENDING', false],
      ]),
    );
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.incidentId === opened.transition!.incidentId)).toBe(true);
    // Queued with the delivery id as the job id.
    for (const r of rows) expect((await queue.getJob(r.id))?.data).toEqual({ deliveryId: r.id });
    void all;
    void downOnly;
  });

  it('monitors with alerts off create no deliveries', async () => {
    const { workspaceId, monitor } = await workspace();
    await w.dataSource.getRepository(Monitor).update(monitor.id, { alertsEnabled: false });
    await channel(workspaceId);
    w.http.check.mockResolvedValue(failed);
    await check(monitor);
    const opened = await check(monitor);
    expect(opened).toMatchObject({ transition: { type: 'OPENED' }, deliveryIds: [] });
  });
});

describe('maintenance: stale deliveries', () => {
  it('re-queues PENDING deliveries older than 10 minutes without a job; marks given-up ones FAILED', async () => {
    const { workspaceId } = await workspace();
    const c = await channel(workspaceId);
    const old = new Date(Date.now() - STALE_DELIVERY_MS - 60_000);
    const lost = await pendingDelivery(c.id, { isTest: true });
    const gaveUp = await pendingDelivery(c.id, { isTest: true });
    const fresh = await pendingDelivery(c.id, { isTest: true });
    await w.dataSource
      .getRepository(AlertDelivery)
      .update([lost.id, gaveUp.id], { createdAt: old });
    // A job that already used up its attempts (e.g. the worker crashed on each one).
    const getJob = queue.getJob.bind(queue);
    const spy = jest.spyOn(queue, 'getJob').mockImplementation(async (id: string) =>
      id === gaveUp.id
        ? ({
            isFailed: async () => true,
            failedReason: 'worker crashed',
          } as unknown as Job<DeliverJobData>)
        : getJob(id),
    );

    const result = await w.moduleRef.get(MaintenanceService).requeueStaleDeliveries();

    expect(result).toEqual({ requeued: 1, failed: 1 });
    expect(await queue.getJob(lost.id)).toBeDefined();
    expect(await queue.getJob(fresh.id)).toBeUndefined();
    expect(await reloadDelivery(gaveUp.id)).toMatchObject({
      status: 'FAILED',
      error: 'worker crashed',
    });
    spy.mockRestore();
  });
});

describe('end to end with real BullMQ workers', () => {
  let live: TestWorker;
  beforeAll(async () => {
    live = await createTestWorker({
      start: true,
      override: (b) => b.overrideProvider(TargetGuardService).useValue(testGuard),
    });
  });
  afterAll(() => live?.close());

  it('a failing webhook is tried 5 times, then FAILED with its error and ALERT_FAILED', async () => {
    await live.reset();
    respondWith = 503;
    const { workspaceId, monitor } = await workspace();
    const c = await channel(workspaceId);
    const incident = await openIncident(monitor);
    const d = await pendingDelivery(c.id, { incidentId: incident.id });
    const liveQueue = live.moduleRef.get<Queue<DeliverJobData>>(getQueueToken(NOTIFICATIONS_QUEUE));
    await liveQueue.add(
      'deliver',
      { deliveryId: d.id },
      { jobId: d.id, attempts: 5, backoff: { type: 'exponential', delay: 50 } },
    );

    const deadline = Date.now() + 15_000;
    while ((await reloadDelivery(d.id)).status === 'PENDING' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }

    expect(received).toHaveLength(5);
    expect(await reloadDelivery(d.id)).toMatchObject({
      status: DeliveryStatus.FAILED,
      attempts: 5,
      responseCode: 503,
      error: 'HTTP 503: status 503',
      deliveredAt: null,
    });
    expect(
      await w.dataSource.getRepository(AlertChannel).findOneByOrFail({ id: c.id }),
    ).toMatchObject({ lastDeliveryStatus: 'FAILED' });
    expect(await timeline(incident.id)).toEqual([
      expect.objectContaining({
        eventType: 'ALERT_FAILED',
        message: 'Down alert to Ops hook failed: HTTP 503: status 503',
        metadata: expect.objectContaining({ attempt: 5 }),
      }),
    ]);
  }, 30_000);
});
