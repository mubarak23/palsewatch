import 'reflect-metadata';
import { type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { getEnv } from './config/env';
import { WorkerModule } from './worker.module';

/**
 * Starts the worker (BullMQ consumers, no HTTP). `shutdownHooks: false` when another
 * entrypoint (combined.ts) owns signal handling and closes the context itself.
 */
export async function startWorker({ shutdownHooks = true } = {}): Promise<INestApplicationContext> {
  const env = getEnv(); // crash fast on invalid config
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.useLogger(logger);
  if (shutdownHooks) app.enableShutdownHooks();

  if (env.ALLOW_PRIVATE_TARGETS) {
    logger.warn(
      'ALLOW_PRIVATE_TARGETS=true: SSRF private-range checks are DISABLED (dev/E2E only)',
    );
  }

  logger.log(`Worker started (concurrency=${env.WORKER_CONCURRENCY})`);
  return app;
}

if (require.main === module) void startWorker();
