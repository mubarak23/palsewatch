import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { getEnv } from '../config/env';
import { HttpExceptionFilter } from './filters/http-exception.filter';
import { createValidationPipe } from './pipes/validation.pipe';

/** Global HTTP configuration, shared by main.ts and integration tests. */
export function setupApp(app: NestExpressApplication): NestExpressApplication {
  const env = getEnv();
  // Proxies in front of the API; needed for throttling by real client IP.
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.use(apiHelmet(env.NODE_ENV === 'production'));
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new HttpExceptionFilter());
  return app;
}

/**
 * Security headers for a JSON + SSE API (helmet's defaults, plus): nothing on a response may
 * load or be framed, since the API never serves HTML. HSTS only in production (https).
 */
export function apiHelmet(production: boolean) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    strictTransportSecurity: production
      ? { maxAge: 63_072_000, includeSubDomains: true, preload: false }
      : false,
  });
}
