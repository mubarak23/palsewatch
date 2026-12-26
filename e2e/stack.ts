/**
 * Ports, URLs and env of the E2E stack. Everything here is test-only and runs next to (never
 * instead of) a dev stack: its own ports, database, BullMQ prefix and build folders.
 *
 * The API runs with cwd = e2e/, so it never loads the repo's .env. Every value it needs is set
 * here, and RESEND_API_KEY is blank, so alert emails are logged, never sent.
 */
import { resolve } from 'node:path';

export const E2E_DIR = __dirname;
export const ROOT_DIR = resolve(__dirname, '..');
export const API_DIR = resolve(ROOT_DIR, 'apps/api');
export const WEB_DIR = resolve(ROOT_DIR, 'apps/web');
/** Compiled API for E2E (the dev stack keeps using apps/api/dist). */
export const API_DIST = resolve(API_DIR, 'dist-e2e');
/** Next.js build for E2E (the dev stack keeps using apps/web/.next). */
export const WEB_DIST_DIR = '.next-e2e';

export const WEB_PORT = 3100;
export const API_PORT = 4100;
/**
 * The SSRF guard only allows ports 80, 443, 8080 and 8443 (even with ALLOW_PRIVATE_TARGETS),
 * so the target listens on 8080. Override with E2E_TARGET_PORT=8443 if 8080 is taken.
 */
export const TARGET_PORT = Number(process.env.E2E_TARGET_PORT ?? 8080);

export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://127.0.0.1:${API_PORT}`;
export const TARGET_URL = `http://127.0.0.1:${TARGET_PORT}`;
/** What monitors point at. A loopback IP, so the API needs ALLOW_PRIVATE_TARGETS=true. */
export const TARGET_HEALTH_URL = `${TARGET_URL}/health`;

/** Its name must contain "e2e": prepare-db drops and recreates it on every run. */
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://pulsewatch:pulsewatch@localhost:5432/pulsewatch_e2e';
export const E2E_REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6379';
export const BULLMQ_PREFIX = 'e2e';

export const apiEnv: Record<string, string> = {
  NODE_ENV: 'development',
  DATABASE_URL: E2E_DATABASE_URL,
  DATABASE_POOL_MAX: '5',
  REDIS_URL: E2E_REDIS_URL,
  BULLMQ_PREFIX,
  API_PORT: String(API_PORT),
  JWT_SECRET: 'e2e-only-jwt-secret-never-used-anywhere-else',
  COOKIE_SECURE: 'false',
  WEB_ORIGIN: WEB_URL,
  NEXT_PUBLIC_APP_URL: WEB_URL,
  LOG_LEVEL: 'warn',
  // Spec §13.3: thresholds of 2/2 and a 5 s interval, so DOWN and recovery take seconds.
  INCIDENT_FAILURE_THRESHOLD: '2',
  INCIDENT_RECOVERY_THRESHOLD: '2',
  E2E_MIN_INTERVAL: '5',
  ALLOW_PRIVATE_TARGETS: 'true',
  RESEND_API_KEY: '',
  WEBHOOK_SIGNING_SECRET: 'e2e-only-webhook-secret',
  ALERT_RETRY_DELAY_MS: '1000',
};

export const webEnv: Record<string, string> = {
  NEXT_DIST_DIR: WEB_DIST_DIR,
  API_INTERNAL_URL: API_URL,
  NEXT_PUBLIC_APP_URL: WEB_URL,
  NEXT_PUBLIC_API_MOCKING: 'disabled',
  NEXT_TELEMETRY_DISABLED: '1',
};
