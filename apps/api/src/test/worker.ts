import { Test, type TestingModule, type TestingModuleBuilder } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import type { CheckOutcome } from '../monitoring/safe-http/client';
import { SafeHttpClient } from '../monitoring/safe-http/safe-http-client.service';
import { RESOLVE_HOST } from '../monitoring/safe-http/target-guard.service';
import { WorkerModule } from '../worker.module';
import { checksQueue, clearQueues, fakeResolve } from './app';
import { ensureTestDatabase, resetSchema, truncateAll } from './database';

export interface TestWorker {
  moduleRef: TestingModule;
  dataSource: DataSource;
  checksQueue: Queue;
  /** The fake HTTP client (when not using the real one). */
  http: { check: jest.Mock<Promise<CheckOutcome>> };
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

/**
 * WorkerModule against the test database and the `pw-test` queues, with fake DNS.
 * - `start: false` (default): compiled only. BullMQ workers and boot hooks don't run;
 *   tests call processors/services directly, which keeps them deterministic.
 * - `start: true`: full lifecycle; real BullMQ workers consume jobs.
 * - `realHttp: true`: the real SafeHttpClient (with the fake resolver) instead of a mock.
 */
export async function createTestWorker(
  options: {
    start?: boolean;
    realHttp?: boolean;
    /** Extra provider overrides (e.g. a guard that allows a local webhook receiver). */
    override?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
  } = {},
): Promise<TestWorker> {
  await ensureTestDatabase();
  const http = { check: jest.fn<Promise<CheckOutcome>, []>() };
  let builder = Test.createTestingModule({ imports: [WorkerModule] })
    .overrideProvider(RESOLVE_HOST)
    .useValue(fakeResolve);
  if (!options.realHttp) builder = builder.overrideProvider(SafeHttpClient).useValue(http);
  if (options.override) builder = options.override(builder);

  const moduleRef = await builder.compile();
  moduleRef.useLogger(false);
  const dataSource = moduleRef.get(DataSource);
  await resetSchema(dataSource);
  await clearQueues(moduleRef);
  if (options.start) await moduleRef.init();

  return {
    moduleRef,
    dataSource,
    checksQueue: checksQueue(moduleRef),
    http: http as TestWorker['http'],
    reset: async () => {
      http.check.mockReset();
      await truncateAll(dataSource);
      await clearQueues(moduleRef);
    },
    close: () => moduleRef.close(),
  };
}
