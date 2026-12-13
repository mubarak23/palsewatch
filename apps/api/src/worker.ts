import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { getEnv } from './config/env';
import { WorkerModule } from './worker.module';

async function bootstrap(): Promise<void> {
  const env = getEnv(); // crash fast on invalid config
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.useLogger(logger);
  app.enableShutdownHooks();

  if (env.ALLOW_PRIVATE_TARGETS) {
    logger.warn(
      'ALLOW_PRIVATE_TARGETS=true: SSRF private-range checks are DISABLED (dev/E2E only)',
    );
  }

  logger.log(`Worker started (concurrency=${env.WORKER_CONCURRENCY})`);
}

void bootstrap();
