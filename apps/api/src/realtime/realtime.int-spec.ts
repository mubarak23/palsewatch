import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { JwtService } from '@nestjs/jwt';
import {
  CheckResult,
  IncidentStatus,
  MonitorStatus,
  SSE_SESSION_EXPIRED,
  SseEvent,
} from '@pulsewatch/shared';
import { Incident, Monitor } from '../database/entities';
import { createTestApp, registerUser, type Session, type TestApp } from '../test/app';
import { EventBus, MAX_STREAMS_PER_USER } from './event-bus.service';
import { EventPublisher } from './event-publisher.service';

let t: TestApp;
let port: number;
let ada: Session;
let bus: EventBus;
let publisher: EventPublisher;

interface Frame {
  event: string;
  data: unknown;
}

interface OpenStream {
  status: number;
  headers: http.IncomingHttpHeaders;
  /** Raw text received so far (comments included). */
  raw: () => string;
  frames: Frame[];
  ended: Promise<void>;
  waitFor: (pred: (f: Frame) => boolean, ms?: number) => Promise<Frame>;
  close: () => void;
}

/** Opens `GET /api/events/stream` on the listening test server and parses frames as they come. */
function openStream(cookie: string | null): Promise<OpenStream> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: '/api/events/stream',
        headers: cookie ? { Cookie: cookie } : {},
      },
      (res) => {
        let raw = '';
        let buffer = '';
        const frames: Frame[] = [];
        const waiters: { pred: (f: Frame) => boolean; done: (f: Frame) => void }[] = [];
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
          buffer += chunk;
          let idx: number;
          while ((idx = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (!event || data === undefined) continue;
            const frame = { event, data: JSON.parse(data) as unknown };
            frames.push(frame);
            for (const w of [...waiters]) {
              if (w.pred(frame)) {
                waiters.splice(waiters.indexOf(w), 1);
                w.done(frame);
              }
            }
          }
        });
        const ended = new Promise<void>((done) => {
          res.on('end', done);
          res.on('close', done);
        });
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          raw: () => raw,
          frames,
          ended,
          waitFor: (pred, ms = 3000) =>
            new Promise((done, fail) => {
              const hit = frames.find(pred);
              if (hit) return done(hit);
              const timer = setTimeout(() => fail(new Error('No matching SSE frame')), ms);
              waiters.push({
                pred,
                done: (f) => {
                  clearTimeout(timer);
                  done(f);
                },
              });
            }),
          close: () => req.destroy(),
        });
      },
    );
    req.on('error', reject);
  });
}

const until = async (cond: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('Condition not met in time');
    await new Promise((r) => setTimeout(r, 20));
  }
};

const streams: OpenStream[] = [];
async function stream(cookie: string | null) {
  const s = await openStream(cookie);
  streams.push(s);
  return s;
}

/** Waits until the stream's workspace subscription is live, so a publish can't race it. */
async function ready(s: OpenStream) {
  await until(() => s.raw().includes(': connected'));
  await new Promise((r) => setTimeout(r, 50));
}

beforeAll(async () => {
  t = await createTestApp();
  await t.app.listen(0, '127.0.0.1');
  port = (t.app.getHttpServer().address() as AddressInfo).port;
  bus = t.app.get(EventBus);
  publisher = t.app.get(EventPublisher);
});
beforeEach(async () => {
  await t.reset();
  ada = await registerUser(t, 'Ada');
});
afterEach(async () => {
  for (const s of streams.splice(0)) s.close();
  await until(() => bus.streamCount() === 0);
});
afterAll(() => t?.close());

describe('GET /api/events/stream', () => {
  it('requires a session', async () => {
    const s = await stream(null);
    expect(s.status).toBe(401);
  });

  it('streams with SSE headers and an immediate comment', async () => {
    const s = await stream(ada.cookie);
    expect(s.status).toBe(200);
    expect(s.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(s.headers['cache-control']).toBe('no-cache, no-transform');
    expect(s.headers['x-accel-buffering']).toBe('no');
    await until(() => s.raw().startsWith(': connected\n\n'));
  });

  it("forwards only the caller's workspace events, in order", async () => {
    const bob = await registerUser(t, 'Bob');
    const a = await stream(ada.cookie);
    const b = await stream(bob.cookie);
    await ready(a);
    await ready(b);

    const checked = {
      monitorId: 'm1',
      result: CheckResult.FAILURE,
      httpStatus: 503,
      responseTimeMs: 80,
      checkedAt: new Date().toISOString(),
      status: MonitorStatus.DOWN,
    };
    await publisher.publish(ada.workspace.id, SseEvent.MONITOR_CHECKED, checked);
    await publisher.publish(ada.workspace.id, SseEvent.MONITOR_STATUS_CHANGED, {
      monitorId: 'm1',
      from: MonitorStatus.UP,
      to: MonitorStatus.DOWN,
    });

    await a.waitFor((f) => f.event === SseEvent.MONITOR_STATUS_CHANGED);
    expect(a.frames).toEqual([
      { event: 'monitor.checked', data: checked },
      { event: 'monitor.status_changed', data: { monitorId: 'm1', from: 'UP', to: 'DOWN' } },
    ]);
    await new Promise((r) => setTimeout(r, 100));
    expect(b.frames).toEqual([]);
  });

  it(`allows ${MAX_STREAMS_PER_USER} streams per user, then 429; closing one frees a slot`, async () => {
    const open: OpenStream[] = [];
    for (let i = 0; i < MAX_STREAMS_PER_USER; i++) {
      const s = await stream(ada.cookie);
      expect(s.status).toBe(200);
      open.push(s);
    }
    const extra = await stream(ada.cookie);
    expect(extra.status).toBe(429);

    // Another user is not affected.
    const bob = await registerUser(t, 'Bob');
    expect((await stream(bob.cookie)).status).toBe(200);

    open[0]!.close();
    await until(() => bus.streamCount() === MAX_STREAMS_PER_USER);
    expect((await stream(ada.cookie)).status).toBe(200);
  });

  it('unsubscribes when the last stream closes and resubscribes on the next', async () => {
    const s = await stream(ada.cookie);
    await ready(s);
    s.close();
    await until(() => bus.streamCount() === 0);

    const again = await stream(ada.cookie);
    await ready(again);
    await publisher.publish(ada.workspace.id, SseEvent.INCIDENT_OPENED, {
      incidentId: 'i1',
      monitorId: 'm1',
      title: 'Payment API is down',
    });
    await again.waitFor((f) => f.event === SseEvent.INCIDENT_OPENED);
  });

  it('sends session.expired and closes when the session expires', async () => {
    const jwt = t.app.get(JwtService);
    const token = await jwt.signAsync(
      { sub: ada.user.id, workspaceId: ada.workspace.id },
      { expiresIn: 1 },
    );
    const s = await stream(`pw_session=${token}`);
    expect(s.status).toBe(200);
    await s.waitFor((f) => f.event === SSE_SESSION_EXPIRED, 3000);
    await s.ended;
    await until(() => bus.streamCount() === 0);
  });

  it('pausing a DOWN monitor publishes the status change and the resolved incident', async () => {
    const res = await t
      .http()
      .post('/api/monitors')
      .set('Cookie', ada.cookie)
      .send({ name: 'Payment API', url: 'https://payments.example.com/health' })
      .expect(201);
    const id = (res.body as { id: string }).id;
    await t.dataSource.getRepository(Monitor).update(id, { status: MonitorStatus.DOWN });
    const incident = await t.dataSource.getRepository(Incident).save({
      monitorId: id,
      workspaceId: ada.workspace.id,
      title: 'Payment API is down',
      status: IncidentStatus.OPEN,
      cause: 'Expected 200, got 503',
      startedAt: new Date(Date.now() - 90_000),
    });

    const s = await stream(ada.cookie);
    await ready(s);
    await t.http().post(`/api/monitors/${id}/pause`).set('Cookie', ada.cookie).expect(200);

    const resolved = await s.waitFor((f) => f.event === SseEvent.INCIDENT_RESOLVED);
    expect(s.frames.map((f) => f.event)).toEqual(['monitor.status_changed', 'incident.resolved']);
    expect(s.frames[0]!.data).toEqual({ monitorId: id, from: 'DOWN', to: 'PAUSED' });
    expect(resolved.data).toEqual({
      incidentId: incident.id,
      monitorId: id,
      durationSeconds: expect.any(Number),
    });
    expect((resolved.data as { durationSeconds: number }).durationSeconds).toBeGreaterThanOrEqual(
      89,
    );

    await t.http().post(`/api/monitors/${id}/resume`).set('Cookie', ada.cookie).expect(200);
    const resumed = await s.waitFor(
      (f) => f.event === SseEvent.MONITOR_STATUS_CHANGED && s.frames.indexOf(f) > 1,
    );
    expect(resumed.data).toEqual({ monitorId: id, from: 'PAUSED', to: 'PENDING' });
  });

  it('closes open streams on shutdown so the server can stop', async () => {
    const s = await stream(ada.cookie);
    await ready(s);
    await bus.onModuleDestroy();
    await s.ended;
    expect(bus.streamCount()).toBe(0);
  });
});
