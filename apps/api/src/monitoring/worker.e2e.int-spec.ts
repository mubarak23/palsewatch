import { CheckResult, MonitorStatus } from '@pulsewatch/shared';
import { Monitor, MonitorCheck, User, Workspace } from '../database/entities';
import { MonitorSchedulerService } from '../monitors/monitor-scheduler.service';
import { createTestWorker, type TestWorker } from '../test/worker';

/** The real worker: BullMQ consumes jobs, boot reconcile runs. HTTP is faked. */
let w: TestWorker;

async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 100));
  }
}

let monitorId: string;

beforeAll(async () => {
  // Compile only, seed a monitor, then start: boot reconcile must schedule it.
  w = await createTestWorker();
  const user = await w.dataSource
    .getRepository(User)
    .save({ name: 'Ada', email: 'ada@example.com', passwordHash: 'x' });
  const ws = await w.dataSource
    .getRepository(Workspace)
    .save({ name: 'WS', slug: 'ws-e2e', ownerId: user.id });
  monitorId = (
    await w.dataSource.getRepository(Monitor).save({
      workspaceId: ws.id,
      name: 'E2E',
      url: 'https://api.example.com/health',
      intervalSeconds: 3600,
    })
  ).id;
  w.http.check.mockResolvedValue({
    result: CheckResult.SUCCESS,
    httpStatus: 200,
    responseTimeMs: 42,
    errorType: null,
    errorMessage: null,
  });
  await w.moduleRef.init(); // starts BullMQ workers + boot reconcile
});
afterAll(() => w?.close());

const checks = () => w.dataSource.getRepository(MonitorCheck).findBy({ monitorId });

describe('worker end to end', () => {
  it('boot reconcile schedules existing monitors and their first check runs', async () => {
    await waitFor(async () => (await checks()).length >= 1);
    const monitor = await w.dataSource.getRepository(Monitor).findOneByOrFail({ id: monitorId });
    expect(monitor.status).toBe(MonitorStatus.UP);
    expect(monitor.lastResponseTimeMs).toBe(42);

    const schedulers = await w.checksQueue.getJobSchedulers(0, -1);
    expect(schedulers.map((s) => s.key)).toEqual([`monitor:${monitorId}`]);
  });

  it('check-now produces a check within seconds', async () => {
    const before = (await checks()).length;
    await w.moduleRef.get(MonitorSchedulerService).runNow(monitorId);
    await waitFor(async () => (await checks()).length > before, 5000);
  });
});
