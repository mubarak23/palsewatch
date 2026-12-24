import { getQueueToken } from '@nestjs/bullmq';
import { AlertChannelType, AlertEvent, DeliveryStatus, MonitorStatus } from '@pulsewatch/shared';
import type { Job, Queue } from 'bullmq';
import { AlertChannel, AlertDelivery, Monitor, User, Workspace } from '../../database/entities';
import { MaintenanceProcessor } from '../../maintenance/maintenance.processor';
import { emailContent, webhookPayload } from '../../notifications/alert-content';
import { NotificationProcessor } from '../../notifications/notification.processor';
import { EmailSender } from '../../notifications/senders';
import {
  type DeliverJobData,
  NOTIFICATIONS_QUEUE,
  SSL_SCAN_JOB,
  type SslScanJobData,
} from '../../queues/queues.constants';
import { createTestWorker, type TestWorker } from '../../test/worker';
import { CertReadError } from './cert-reader';
import { SslCertReader } from './ssl-cert-reader.service';
import { SslScanService } from './ssl-scan.service';

const DAY = 86_400_000;
const NOW = new Date('2026-12-24T12:00:00Z');
const inDays = (d: number, from = NOW) => new Date(from.getTime() + d * DAY + 3_600_000);

let w: TestWorker;
let ssl: SslScanService;
let notifications: Queue<DeliverJobData>;
/** Fake certificate reader: URL → expiry (or an error). */
const reader = { read: jest.fn<Promise<Date>, [string]>() };
const certs = new Map<string, Date | Error>();

async function workspace(): Promise<string> {
  const user = await w.dataSource
    .getRepository(User)
    .save({ name: 'Ada', email: `ada-${Math.random()}@example.com`, passwordHash: 'x' });
  const ws = await w.dataSource
    .getRepository(Workspace)
    .save({ name: 'WS', slug: `ws-${Math.random().toString(36).slice(2, 8)}`, ownerId: user.id });
  return ws.id;
}

const monitor = (workspaceId: string, over: Partial<Monitor> = {}) =>
  w.dataSource.getRepository(Monitor).save({
    workspaceId,
    name: 'Payment API',
    url: 'https://payments.example.com/health',
    status: MonitorStatus.UP,
    ...over,
  });

const emailChannel = (workspaceId: string, over: Partial<AlertChannel> = {}) =>
  w.dataSource.getRepository(AlertChannel).save({
    workspaceId,
    type: AlertChannelType.EMAIL,
    name: 'Ops',
    destination: 'ops@example.com',
    ...over,
  });

const reload = (id: string) => w.dataSource.getRepository(Monitor).findOneByOrFail({ id });
const deliveries = () =>
  w.dataSource.getRepository(AlertDelivery).find({ order: { createdAt: 'ASC' } });

beforeAll(async () => {
  w = await createTestWorker({
    override: (b) => b.overrideProvider(SslCertReader).useValue(reader),
  });
  ssl = w.moduleRef.get(SslScanService);
  notifications = w.moduleRef.get<Queue<DeliverJobData>>(getQueueToken(NOTIFICATIONS_QUEUE));
});
beforeEach(async () => {
  await w.reset();
  certs.clear();
  reader.read.mockReset().mockImplementation(async (url) => {
    const cert = certs.get(url);
    if (!cert) throw new CertReadError('connect ECONNREFUSED');
    if (cert instanceof Error) throw cert;
    return cert;
  });
});
afterAll(() => w?.close());

describe('SslScanService.scanOne', () => {
  it('stores the expiry with no alert while more than 14 days are left', async () => {
    const m = await monitor(await workspace());
    certs.set(m.url, inDays(40));
    expect(await ssl.scanOne(m.id, NOW)).toBe('updated');
    expect(await reload(m.id)).toMatchObject({
      sslExpiresAt: inDays(40),
      sslAlertedThreshold: null,
    });
    expect(await deliveries()).toEqual([]);
  });

  it('alerts once each at 14, 7 and 1 days left, to every subscribed channel', async () => {
    const ws = await workspace();
    const m = await monitor(ws);
    const ops = await emailChannel(ws);
    await emailChannel(ws, { name: 'Down only', events: [AlertEvent.MONITOR_DOWN] });
    await emailChannel(ws, { name: 'Disabled', enabled: false });
    const expires = new Date(NOW.getTime() + 14 * DAY + 3_600_000);
    certs.set(m.url, expires);

    const at = (daysBefore: number) => new Date(expires.getTime() - daysBefore * DAY - 3_600_000);
    const scans: [number, string][] = [];
    for (const daysBefore of [14, 13, 7, 6, 1, 0]) {
      scans.push([daysBefore, await ssl.scanOne(m.id, at(daysBefore))]);
    }
    expect(scans).toEqual([
      [14, 'alerted'],
      [13, 'updated'],
      [7, 'alerted'],
      [6, 'updated'],
      [1, 'alerted'],
      [0, 'updated'],
    ]);

    const rows = await deliveries();
    expect(rows.map((d) => [d.channelId, d.monitorId, d.incidentId, d.metadata])).toEqual([
      [ops.id, m.id, null, { ssl: { expiresAt: expires.toISOString(), daysLeft: 14 } }],
      [ops.id, m.id, null, { ssl: { expiresAt: expires.toISOString(), daysLeft: 7 } }],
      [ops.id, m.id, null, { ssl: { expiresAt: expires.toISOString(), daysLeft: 1 } }],
    ]);
    expect(rows.every((d) => d.event === AlertEvent.SSL_EXPIRING)).toBe(true);
    expect((await reload(m.id)).sslAlertedThreshold).toBe(1);
    // Queued with the delivery id as job id, like incident alerts.
    for (const d of rows) expect(await notifications.getJob(d.id)).toBeDefined();
  });

  it('sends only the lowest threshold for a certificate first seen close to expiry', async () => {
    const ws = await workspace();
    const m = await monitor(ws);
    await emailChannel(ws);
    certs.set(m.url, inDays(3));
    expect(await ssl.scanOne(m.id, NOW)).toBe('alerted');
    expect((await deliveries()).map((d) => d.metadata?.ssl?.daysLeft)).toEqual([3]);
    expect((await reload(m.id)).sslAlertedThreshold).toBe(7);
  });

  it('alerts again for the next certificate after a renewal', async () => {
    const ws = await workspace();
    const m = await monitor(ws);
    await emailChannel(ws);
    certs.set(m.url, inDays(5));
    await ssl.scanOne(m.id, NOW);
    expect((await reload(m.id)).sslAlertedThreshold).toBe(7);

    certs.set(m.url, inDays(90)); // renewed
    expect(await ssl.scanOne(m.id, NOW)).toBe('updated');
    expect(await reload(m.id)).toMatchObject({
      sslExpiresAt: inDays(90),
      sslAlertedThreshold: null,
    });

    expect(await ssl.scanOne(m.id, new Date(inDays(90).getTime() - 14 * DAY))).toBe('alerted');
    expect(await deliveries()).toHaveLength(2);
  });

  it('tracks the expiry but sends nothing when the monitor has alerts off', async () => {
    const ws = await workspace();
    const m = await monitor(ws, { alertsEnabled: false });
    await emailChannel(ws);
    certs.set(m.url, inDays(2));
    expect(await ssl.scanOne(m.id, NOW)).toBe('updated');
    expect(await reload(m.id)).toMatchObject({ sslExpiresAt: inDays(2), sslAlertedThreshold: 7 });
    expect(await deliveries()).toEqual([]);
  });

  it('keeps the last known expiry when the certificate cannot be read', async () => {
    const m = await monitor(await workspace(), { sslExpiresAt: inDays(30) });
    certs.set(m.url, new CertReadError('TLS handshake timed out after 10000 ms'));
    expect(await ssl.scanOne(m.id, NOW)).toBe('error');
    expect((await reload(m.id)).sslExpiresAt).toEqual(inDays(30));
  });

  it('clears the columns of a monitor that is no longer https', async () => {
    const m = await monitor(await workspace(), {
      url: 'http://payments.example.com/health',
      sslExpiresAt: inDays(30),
      sslAlertedThreshold: 14,
    });
    expect(await ssl.scanOne(m.id, NOW)).toBe('cleared');
    expect(await reload(m.id)).toMatchObject({ sslExpiresAt: null, sslAlertedThreshold: null });
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('skips paused and deleted monitors, and readings for a URL that just changed', async () => {
    const ws = await workspace();
    const paused = await monitor(ws, { status: MonitorStatus.PAUSED });
    expect(await ssl.scanOne(paused.id, NOW)).toBe('skipped');
    expect(await ssl.scanOne('7b0d7a52-1f3c-4a8e-9a55-333333333333', NOW)).toBe('skipped');

    const m = await monitor(ws);
    reader.read.mockImplementationOnce(async () => {
      await w.dataSource.getRepository(Monitor).update(m.id, { url: 'https://other.example.com/' });
      return inDays(3);
    });
    expect(await ssl.scanOne(m.id, NOW)).toBe('skipped');
    expect((await reload(m.id)).sslExpiresAt).toBeNull();
  });
});

describe('SslScanService.scanAll', () => {
  it('scans https monitors that are not paused', async () => {
    const ws = await workspace();
    const a = await monitor(ws, { url: 'https://a.example.com/' });
    const b = await monitor(ws, { url: 'https://b.example.com/' });
    await monitor(ws, { url: 'http://plain.example.com/' });
    await monitor(ws, { url: 'https://paused.example.com/', status: MonitorStatus.PAUSED });
    certs.set(a.url, inDays(60));
    // b fails to connect

    expect(await ssl.scanAll(NOW)).toEqual({
      updated: 1,
      alerted: 0,
      cleared: 0,
      error: 1,
      skipped: 0,
    });
    expect(reader.read.mock.calls.map(([url]) => url).sort()).toEqual([a.url, b.url]);
  });

  it('runs as the ssl-scan maintenance job, for all monitors or one', async () => {
    const ws = await workspace();
    const m = await monitor(ws);
    certs.set(m.url, inDays(60));
    const processor = w.moduleRef.get(MaintenanceProcessor);
    const job = (data: SslScanJobData) => ({ name: SSL_SCAN_JOB, data }) as Job<SslScanJobData>;

    expect(await processor.process(job({ monitorId: m.id }))).toEqual({
      monitorId: m.id,
      outcome: 'updated',
    });
    expect(await processor.process(job({}))).toMatchObject({ updated: 1 });
  });
});

describe('SSL_EXPIRING delivery', () => {
  it('is sent with the monitor and certificate details, without an incident', async () => {
    const ws = await workspace();
    const m = await monitor(ws);
    await emailChannel(ws);
    certs.set(m.url, inDays(7));
    await ssl.scanOne(m.id, NOW);
    const [delivery] = await deliveries();

    const email = w.moduleRef.get(EmailSender);
    const send = jest.spyOn(email, 'send');
    const processor = w.moduleRef.get(NotificationProcessor);
    const result = await processor.process({
      data: { deliveryId: delivery!.id },
      attemptsMade: 0,
      opts: { attempts: 5 },
    } as Job<DeliverJobData>);

    expect(result).toEqual({ outcome: 'sent', attempt: 1 });
    expect((await deliveries())[0]!.status).toBe(DeliveryStatus.SENT);
    const ctx = send.mock.calls[0]![1];
    expect(ctx).toMatchObject({
      event: AlertEvent.SSL_EXPIRING,
      monitor: { id: m.id, name: 'Payment API', url: m.url },
      incident: null,
      ssl: { expiresAt: inDays(7), daysLeft: 7 },
    });
    expect(emailContent(ctx, 'http://localhost:3000').subject).toBe(
      '🟡 [PulseWatch] Payment API: SSL certificate expires in 7 days',
    );
    expect(webhookPayload(ctx)).toMatchObject({ incident: null, ssl: { daysLeft: 7 } });
    send.mockRestore();
  });

  it('is dropped if the monitor was deleted before sending', async () => {
    const ws = await workspace();
    const m = await monitor(ws);
    await emailChannel(ws);
    certs.set(m.url, inDays(1));
    await ssl.scanOne(m.id, NOW);
    const [delivery] = await deliveries();
    await w.dataSource.getRepository(Monitor).delete(m.id); // cascades to the delivery

    const processor = w.moduleRef.get(NotificationProcessor);
    expect(
      await processor.process({
        data: { deliveryId: delivery!.id },
        attemptsMade: 0,
        opts: { attempts: 5 },
      } as Job<DeliverJobData>),
    ).toEqual({ outcome: 'skipped', reason: 'missing' });
  });
});
