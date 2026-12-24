import { getQueueToken } from '@nestjs/bullmq';
import { AlertEvent, DeliveryStatus, MAX_ALERT_CHANNELS_PER_WORKSPACE } from '@pulsewatch/shared';
import type { Queue } from 'bullmq';
import { AlertChannel, AlertDelivery } from '../database/entities';
import { NOTIFICATIONS_QUEUE } from '../queues/queues.constants';
import { createTestApp, registerUser, type Session, type TestApp } from '../test/app';
import { TEST_SEND_LIMIT } from './alerts.service';

let t: TestApp;
let ada: Session;

const as = (s: Session) => ({
  get: (url: string) => t.http().get(`/api${url}`).set('Cookie', s.cookie),
  post: (url: string, body?: object) =>
    t.http().post(`/api${url}`).set('Cookie', s.cookie).send(body),
  patch: (url: string, body: object) =>
    t.http().patch(`/api${url}`).set('Cookie', s.cookie).send(body),
  delete: (url: string) => t.http().delete(`/api${url}`).set('Cookie', s.cookie),
});

const webhook = {
  type: 'WEBHOOK',
  name: 'Ops hook',
  destination: 'https://payments.example.com/hook',
};
const email = { type: 'EMAIL', name: 'On-call', destination: '  OnCall@Example.com ' };

async function createOk(s: Session, body: object = webhook) {
  return (await as(s).post('/alerts/channels', body).expect(201)).body as {
    id: string;
  } & Record<string, unknown>;
}

beforeAll(async () => {
  t = await createTestApp();
});
beforeEach(async () => {
  await t.reset();
  ada = await registerUser(t, 'Ada');
});
afterAll(() => t?.close());

describe('POST /api/alerts/channels', () => {
  it('creates a webhook channel with every event by default', async () => {
    const res = await as(ada).post('/alerts/channels', webhook).expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      type: 'WEBHOOK',
      name: 'Ops hook',
      destination: 'https://payments.example.com/hook',
      events: ['MONITOR_DOWN', 'MONITOR_RECOVERED', 'SSL_EXPIRING'],
      enabled: true,
      lastDeliveryStatus: null,
      lastDeliveryAt: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
  });

  it('normalizes email addresses and keeps chosen events', async () => {
    const res = await as(ada)
      .post('/alerts/channels', { ...email, events: ['MONITOR_DOWN'], enabled: false })
      .expect(201);
    expect(res.body).toMatchObject({
      destination: 'oncall@example.com',
      events: ['MONITOR_DOWN'],
      enabled: false,
    });
  });

  it.each([
    [{ ...email, destination: 'not-an-email' }, 'Enter a valid email address'],
    [{ ...webhook, destination: 'not a url' }, 'Enter a valid URL'],
    [
      { ...webhook, destination: 'http://payments.example.com/hook' },
      'Webhook URL must use https://',
    ],
    [
      { ...webhook, destination: 'https://nowhere.invalid/hook' },
      'Could not resolve the URL hostname',
    ],
  ])('400 for a bad destination %#', async (body, message) => {
    const res = await as(ada).post('/alerts/channels', body).expect(400);
    expect(res.body.details).toEqual([{ field: 'destination', message }]);
  });

  it('400 for bad fields', async () => {
    await as(ada)
      .post('/alerts/channels', { ...webhook, type: 'SMS' })
      .expect(400);
    await as(ada)
      .post('/alerts/channels', { ...webhook, name: '' })
      .expect(400);
    await as(ada)
      .post('/alerts/channels', { ...webhook, events: [] })
      .expect(400);
    await as(ada)
      .post('/alerts/channels', { ...webhook, events: ['NOPE'] })
      .expect(400);
    await as(ada)
      .post('/alerts/channels', { ...webhook, enabled: 'yes' })
      .expect(400);
  });

  it('422 for a webhook pointing at a private address', async () => {
    const res = await as(ada)
      .post('/alerts/channels', { ...webhook, destination: 'https://127.0.0.1/hook' })
      .expect(422);
    expect(res.body.details).toEqual([
      { field: 'destination', message: 'This URL points to a private or disallowed address.' },
    ]);
  });

  it(`allows at most ${MAX_ALERT_CHANNELS_PER_WORKSPACE} channels per workspace`, async () => {
    const ws = ada.workspace.id;
    await t.dataSource.getRepository(AlertChannel).insert(
      Array.from({ length: MAX_ALERT_CHANNELS_PER_WORKSPACE }, (_, i) => ({
        workspaceId: ws,
        type: 'EMAIL' as never,
        name: `c${i}`,
        destination: `c${i}@example.com`,
      })),
    );
    const res = await as(ada).post('/alerts/channels', email).expect(400);
    expect(res.body.message).toBe('A workspace can have at most 20 channels');
  });
});

describe('GET/PATCH/DELETE /api/alerts/channels', () => {
  it('lists oldest first, edits and deletes', async () => {
    const a = await createOk(ada, webhook);
    const b = await createOk(ada, email);
    expect(
      (await as(ada).get('/alerts/channels').expect(200)).body.map((c: { id: string }) => c.id),
    ).toEqual([a.id, b.id]);

    const patched = await as(ada)
      .patch(`/alerts/channels/${b.id}`, {
        name: 'Pager',
        events: ['MONITOR_RECOVERED'],
        enabled: false,
      })
      .expect(200);
    expect(patched.body).toMatchObject({
      name: 'Pager',
      events: ['MONITOR_RECOVERED'],
      enabled: false,
    });

    await as(ada).delete(`/alerts/channels/${a.id}`).expect(204);
    expect((await as(ada).get('/alerts/channels').expect(200)).body).toHaveLength(1);
  });

  it('validates a changed destination against the channel type; the type cannot change', async () => {
    const c = await createOk(ada, email);
    await as(ada)
      .patch(`/alerts/channels/${c.id}`, { destination: 'https://payments.example.com/x' })
      .expect(400);
    const ok = await as(ada)
      .patch(`/alerts/channels/${c.id}`, { destination: 'Pager@Example.com' })
      .expect(200);
    expect(ok.body.destination).toBe('pager@example.com');
    await as(ada).patch(`/alerts/channels/${c.id}`, { type: 'WEBHOOK' }).expect(400);

    const h = await createOk(ada, webhook);
    await as(ada)
      .patch(`/alerts/channels/${h.id}`, { destination: 'https://10.0.0.1/hook' })
      .expect(422);
  });

  it("404 for another workspace's channel, unknown ids and non-UUIDs; 401 without a session", async () => {
    const c = await createOk(ada);
    const eve = await registerUser(t, 'Eve');
    expect((await as(eve).get('/alerts/channels').expect(200)).body).toEqual([]);
    await as(eve).patch(`/alerts/channels/${c.id}`, { name: 'x' }).expect(404);
    await as(eve).delete(`/alerts/channels/${c.id}`).expect(404);
    await as(eve).post(`/alerts/channels/${c.id}/test`).expect(404);
    await as(eve).get(`/alerts/channels/${c.id}/deliveries`).expect(404);
    await as(ada).delete('/alerts/channels/00000000-0000-4000-8000-000000000000').expect(404);
    await as(ada).get('/alerts/channels/nope/deliveries').expect(404);
    await t.http().get('/api/alerts/channels').expect(401);
  });
});

describe('POST /api/alerts/channels/:id/test', () => {
  it('queues a test delivery (202), even for a disabled channel', async () => {
    const c = await createOk(ada, { ...webhook, enabled: false, events: ['MONITOR_RECOVERED'] });
    expect((await as(ada).post(`/alerts/channels/${c.id}/test`).expect(202)).body).toEqual({
      queued: true,
    });

    const [d] = await t.dataSource.getRepository(AlertDelivery).findBy({ channelId: c.id });
    expect(d).toMatchObject({
      isTest: true,
      incidentId: null,
      event: AlertEvent.MONITOR_RECOVERED, // the channel's first event when it skips MONITOR_DOWN
      status: DeliveryStatus.PENDING,
    });
    const queue = t.app.get<Queue>(getQueueToken(NOTIFICATIONS_QUEUE));
    const job = await queue.getJob(d!.id);
    expect(job?.data).toEqual({ deliveryId: d!.id });
    expect(job?.opts).toMatchObject({ attempts: 5, backoff: { type: 'exponential', delay: 50 } });
  });

  it(`allows ${TEST_SEND_LIMIT} test sends per channel per minute`, async () => {
    const c = await createOk(ada);
    for (let i = 0; i < TEST_SEND_LIMIT; i++)
      await as(ada).post(`/alerts/channels/${c.id}/test`).expect(202);
    await as(ada).post(`/alerts/channels/${c.id}/test`).expect(429);
  });
});

describe('GET /api/alerts/channels/:id/deliveries', () => {
  it('pages the history newest first', async () => {
    const c = await createOk(ada);
    const repo = t.dataSource.getRepository(AlertDelivery);
    for (let i = 0; i < 3; i++) {
      await repo.save({
        channelId: c.id,
        event: AlertEvent.MONITOR_DOWN,
        isTest: i === 0,
        status: i === 2 ? DeliveryStatus.FAILED : DeliveryStatus.SENT,
        attempts: i === 2 ? 5 : 1,
        responseCode: i === 2 ? 503 : 200,
        error: i === 2 ? 'HTTP 503' : null,
        createdAt: new Date(Date.now() - (3 - i) * 60_000),
      });
    }
    const res = await as(ada).get(`/alerts/channels/${c.id}/deliveries?limit=2`).expect(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(res.body.data[0]).toEqual({
      id: expect.any(String),
      channelId: c.id,
      incidentId: null,
      monitorId: null,
      event: 'MONITOR_DOWN',
      isTest: false,
      status: 'FAILED',
      attempts: 5,
      responseCode: 503,
      error: 'HTTP 503',
      createdAt: expect.any(String),
      deliveredAt: null,
    });
  });
});
