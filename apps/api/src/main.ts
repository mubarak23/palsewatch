import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import 'reflect-metadata';
import { AppModule } from './app.module';
import { setupApp } from './common/setup-app';
import { getEnv } from './config/env';

/**
 * Starts the HTTP API. `shutdownHooks: false` when another entrypoint (combined.ts) owns
 * signal handling and closes the app itself.
 */
export async function startApi({ shutdownHooks = true } = {}): Promise<NestExpressApplication> {
  const env = getEnv(); // crash fast on invalid config
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.useLogger(logger);
  setupApp(app);
  if (shutdownHooks) app.enableShutdownHooks();

  if (env.ALLOW_PRIVATE_TARGETS) {
    logger.warn(
      'ALLOW_PRIVATE_TARGETS=true: SSRF private-range checks are DISABLED (dev/E2E only)',
    );
  }

  await app.listen(env.API_PORT);
  logger.log(`API listening on http://localhost:${env.API_PORT}/api`);
  return app;
}

if (require.main === module) void startApi();
