import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Queue } from 'bullmq';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { setupApp } from '../common/setup-app';
import { THROTTLE_CONFIG, type ThrottleConfig } from '../common/throttle/throttle';
import type { ResolveHost } from '../monitoring/safe-http/guard';
import { RESOLVE_HOST } from '../monitoring/safe-http/target-guard.service';
import {
  MAINTENANCE_QUEUE,
  MONITOR_CHECKS_QUEUE,
  NOTIFICATIONS_QUEUE,
} from '../queues/queues.constants';
import { ensureTestDatabase, resetSchema, truncateAll } from './database';

/** Fake DNS for integration tests: no network access. Unknown hosts fail with ENOTFOUND. */
export const FAKE_DNS: Record<string, string[]> = {
  'api.example.com': ['93.184.216.34'],
  'payments.example.com': ['93.184.216.35'],
  'status.example.org': ['93.184.216.36'],
  'intranet.example.com': ['10.1.2.3'],
  // "DNS changed after creation": public name that now points at loopback.
  'rebound.example.com': ['127.0.0.1'],
};

export const fakeResolve: ResolveHost = async (host) => {
  const found = FAKE_DNS[host];
  if (!found) {
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
  }
  return found;
};

/** The monitor-checks queue of an app or worker context. */
export const checksQueue = (ctx: INestApplicationContext) =>
  ctx.get<Queue>(getQueueToken(MONITOR_CHECKS_QUEUE));

/** Removes every job and scheduler from the test queues. */
export async function clearQueues(ctx: INestApplicationContext): Promise<void> {
  for (const name of [MONITOR_CHECKS_QUEUE, MAINTENANCE_QUEUE, NOTIFICATIONS_QUEUE]) {
    await ctx.get<Queue>(getQueueToken(name)).obliterate({ force: true });
  }
}

export interface TestApp {
  app: NestExpressApplication;
  dataSource: DataSource;
  checksQueue: Queue;
  http: () => ReturnType<typeof request>;
  /** Empties every table (call in beforeEach). */
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

/** Boots the real AppModule against the test database with a fresh schema. */
export async function createTestApp(options: { throttle?: ThrottleConfig } = {}): Promise<TestApp> {
  await ensureTestDatabase();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(RESOLVE_HOST)
    .useValue(fakeResolve)
    .overrideProvider(THROTTLE_CONFIG)
    .useValue(options.throttle ?? { enabled: false })
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  setupApp(app);
  await app.init();

  const dataSource = app.get(DataSource);
  await resetSchema(dataSource);

  return {
    app,
    dataSource,
    http: () => request(app.getHttpServer()),
    checksQueue: checksQueue(app),
    reset: async () => {
      await truncateAll(dataSource);
      await clearQueues(app);
    },
    close: () => app.close(),
  };
}

export interface Session {
  cookie: string;
  user: { id: string; name: string; email: string };
  workspace: { id: string; name: string; slug: string };
}

let counter = 0;

/** Registers a fresh user and returns its session cookie. */
export async function registerUser(t: TestApp, name = 'Ada Lovelace'): Promise<Session> {
  counter += 1;
  const res = await t
    .http()
    .post('/api/auth/register')
    .send({ name, email: `user${counter}-${Date.now()}@example.com`, password: 'Password123' })
    .expect(201);
  return { cookie: sessionCookie(res.headers['set-cookie']), ...res.body };
}

/** `pw_session=...` from a Set-Cookie header, ready for `.set('Cookie', ...)`. */
export function sessionCookie(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const match = list.find((c) => c.startsWith('pw_session='));
  if (!match) throw new Error('No pw_session cookie was set');
  return match.split(';')[0]!;
}
