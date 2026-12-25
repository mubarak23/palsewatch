import { CheckResult, MonitorStatus } from '@pulsewatch/shared';
import { Monitor, MonitorCheck, User, Workspace } from '../database/entities';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { MonitorSchedulerService } from '../monitors/monitor-scheduler.service';
import {
  MAINTENANCE_QUEUE,
  PURGE_JOB,
  RECONCILE_JOB,
  SSL_SCAN_JOB,
} from '../queues/queues.constants';
import { createTestWorker, type TestWorker } from '../test/worker';
import { MaintenanceProcessor } from './maintenance.processor';
import { MaintenanceService } from './maintenance.service';

let w: TestWorker;
let maintenance: MaintenanceService;
let scheduler: MonitorSchedulerService;

async function workspace() {
  const user = await w.dataSource
    .getRepository(User)
    .save({ name: 'Ada', email: `ada-${Math.random()}@example.com`, passwordHash: 'x' });
  return w.dataSource
    .getRepository(Workspace)
    .save({ name: 'WS', slug: `ws-${Math.random().toString(36).slice(2, 8)}`, ownerId: user.id });
}

const monitor = async (workspaceId: string, over: Partial<Monitor> = {}) =>
  w.dataSource.getRepository(Monitor).save({
    workspaceId,
    name: 'M',
    url: 'https://api.example.com/',
    ...over,
  });

beforeAll(async () => {
  w = await createTestWorker();
  maintenance = w.moduleRef.get(MaintenanceService);
  scheduler = w.moduleRef.get(MonitorSchedulerService);
});
beforeEach(() => w.reset());
afterAll(() => w?.close());

describe('reconcileSchedulers', () => {
  it('adds missing, fixes wrong intervals, removes paused and orphaned', async () => {
    const ws = await workspace();
    const missing = await monitor(ws.id, { intervalSeconds: 60 });
    const wrongInterval = await monitor(ws.id, { intervalSeconds: 300, status: MonitorStatus.UP });
    const correct = await monitor(ws.id, { intervalSeconds: 600, status: MonitorStatus.DOWN });
    const paused = await monitor(ws.id, { status: MonitorStatus.PAUSED });
    const orphan = '7b0d7a52-1f3c-4a8e-9a55-333333333333';

    await scheduler.upsert({ id: wrongInterval.id, intervalSeconds: 60 });
    await scheduler.upsert(correct);
    await scheduler.upsert(paused);
    await scheduler.upsert({ id: orphan, intervalSeconds: 60 });

    expect(await maintenance.reconcileSchedulers()).toEqual({ added: 1, updated: 1, removed: 2 });
    expect(Object.fromEntries(await scheduler.list())).toEqual({
      [missing.id]: 60_000,
      [wrongInterval.id]: 300_000,
      [correct.id]: 600_000,
    });
  });

  it('is idempotent and never duplicates schedulers or queued checks', async () => {
    const ws = await workspace();
    await monitor(ws.id);
    await monitor(ws.id);
    await maintenance.reconcileSchedulers();
    const jobsAfterFirst = await w.checksQueue.getJobCounts('waiting', 'delayed', 'prioritized');

    expect(await maintenance.reconcileSchedulers()).toEqual({ added: 0, updated: 0, removed: 0 });
    expect((await scheduler.list()).size).toBe(2);
    expect(await w.checksQueue.getJobCounts('waiting', 'delayed', 'prioritized')).toEqual(
      jobsAfterFirst,
    );
  });
});

describe('purgeChecks', () => {
  it('deletes checks older than CHECK_RETENTION_DAYS in batches and keeps recent ones', async () => {
    const ws = await workspace();
    const m = await monitor(ws.id);
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const at = (daysAgo: number) => new Date(now - daysAgo * day);
    const row = (checkedAt: Date) => ({
      monitorId: m.id,
      result: CheckResult.SUCCESS,
      responseTimeMs: 100,
      checkedAt,
    });
    // Retention default: 30 days.
    await w.dataSource
      .getRepository(MonitorCheck)
      .insert([...Array.from({ length: 25 }, (_, i) => row(at(31 + i))), row(at(29)), row(at(1))]);

    expect(await maintenance.purgeChecks(now, 10)).toBe(25); // 3 batches: 10 + 10 + 5
    const left = await w.dataSource.getRepository(MonitorCheck).find();
    expect(left).toHaveLength(2);
  });
});

describe('restoreIfLost', () => {
  it('re-registers the maintenance schedulers after Redis lost them, and only then', async () => {
    const processor = w.moduleRef.get(MaintenanceProcessor);
    const queue = w.moduleRef.get<Queue>(getQueueToken(MAINTENANCE_QUEUE));
    // The queues were just cleared: the same state as a Redis without persistence after a restart.
    expect(await queue.getJobScheduler(RECONCILE_JOB)).toBeFalsy();

    expect(await processor.restoreIfLost()).toBe(true);
    for (const id of [RECONCILE_JOB, PURGE_JOB, SSL_SCAN_JOB]) {
      expect(await queue.getJobScheduler(id)).toBeTruthy();
    }
    expect(await processor.restoreIfLost()).toBe(false);
  });
});
