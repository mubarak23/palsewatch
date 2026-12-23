/**
 * Runs before every integration test file (jest.int.config.json → setupFiles), before any
 * app code calls getEnv(). Points DATABASE_URL at the test database so the real AppModule,
 * the TypeORM CLI options and the helpers all use it.
 *
 * Test database: TEST_DATABASE_URL, or `<DATABASE_URL db name>_test` on the same server.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';

const candidates = [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')];
const paths = candidates.filter((p) => existsSync(p));
if (paths.length > 0) loadDotenv({ path: paths, quiet: true } as Parameters<typeof loadDotenv>[0]);

if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
} else if (process.env.DATABASE_URL) {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `${url.pathname.replace(/^\//, '')}_test`;
  process.env.DATABASE_URL = url.toString();
}

process.env.LOG_LEVEL = 'fatal';
// Alert retries back off from 50 ms instead of 10 s, so 5 attempts finish in under a second.
process.env.ALERT_RETRY_DELAY_MS = '50';
// Never send real email from tests, even when the developer's .env has a live Resend key:
// the email sender falls back to its console transport.
process.env.RESEND_API_KEY = '';
// Own BullMQ key space: tests never see or touch the dev worker's queues.
process.env.BULLMQ_PREFIX = 'pw-test';
