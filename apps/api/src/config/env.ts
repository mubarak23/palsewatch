import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const int = (min: number, def: number) => z.coerce.number().int().min(min).default(def);

const JWT_SECRET_PLACEHOLDER = 'change-me-to-a-random-string-of-32-plus-chars';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().url(),
    /** Connections per pool. The combined API + worker process (free hosting) opens two pools. */
    DATABASE_POOL_MAX: int(1, 10),
    /**
     * PEM CA certificate for verified TLS to Postgres (e.g. Supabase's CA). When set, the URL
     * must not carry `sslmode`, which would override it. `\n` escapes are accepted.
     */
    DATABASE_SSL_CA: z
      .string()
      .optional()
      .transform((v) => (v ? v.replace(/\\n/g, '\n') : undefined)),
    REDIS_URL: z.string().url(),
    /** Redis key prefix for BullMQ queues (tests use their own so they never touch dev queues). */
    BULLMQ_PREFIX: z.string().min(1).default('bull'),

    /** Falls back to `PORT` (set by Render and most hosts) when unset; see `parseEnv`. */
    API_PORT: int(1, 4000),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_EXPIRES_IN: z
      .string()
      .regex(/^\d+[smhd]$/, 'JWT_EXPIRES_IN must look like 30m, 12h or 7d')
      .default('7d'),
    COOKIE_NAME: z.string().min(1).default('pw_session'),
    COOKIE_SECURE: bool,
    WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
    /**
     * Proxies in front of the API whose X-Forwarded-For entries are trusted (Express
     * `trust proxy`), so throttling sees the real client IP. 1 = one load balancer;
     * 2 = Vercel (web) + the API host's load balancer. See DECISIONS (Phase 6 Part 3).
     */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

    WORKER_CONCURRENCY: int(1, 20),
    CHECK_MAX_BODY_BYTES: int(1024, 65536),
    CHECK_MAX_REDIRECTS: int(0, 5),
    CHECK_RETENTION_DAYS: int(1, 30),
    INCIDENT_FAILURE_THRESHOLD: int(1, 2),
    INCIDENT_RECOVERY_THRESHOLD: int(1, 2),
    ALLOW_PRIVATE_TARGETS: bool,
    /** Test-only: lowest allowed monitor interval in seconds. Rejected in production. */
    E2E_MIN_INTERVAL: z.coerce.number().int().min(1).optional(),

    RESEND_API_KEY: z
      .string()
      .optional()
      .transform((v) => v || undefined),
    ALERT_FROM_EMAIL: z.string().min(3).default('PulseWatch <alerts@pulsewatch.dev>'),
    WEBHOOK_SIGNING_SECRET: z.string().min(1),
    /** First retry delay of a failed alert; doubles each attempt (spec §7.1: 10 s). */
    ALERT_RETRY_DELAY_MS: int(0, 10_000),

    NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });

    if (env.ALLOW_PRIVATE_TARGETS) fail('ALLOW_PRIVATE_TARGETS', 'must be false in production');
    if (env.E2E_MIN_INTERVAL !== undefined)
      fail('E2E_MIN_INTERVAL', 'must not be set in production');
    if (!env.COOKIE_SECURE) fail('COOKIE_SECURE', 'must be true in production');
    if (env.JWT_SECRET === JWT_SECRET_PLACEHOLDER)
      fail('JWT_SECRET', 'must be changed in production');
    if (env.WEBHOOK_SIGNING_SECRET === 'change-me')
      fail('WEBHOOK_SIGNING_SECRET', 'must be changed in production');
  });

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'EnvValidationError';
  }
}

/** Pure parser, used by tests and by `getEnv()`. */
export function parseEnv(raw: NodeJS.ProcessEnv): Env {
  // An empty value means "unset", so defaults apply (hosts often create blank variables).
  const input = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ''));
  const result = envSchema.safeParse({ ...input, API_PORT: input.API_PORT || input.PORT });
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return result.data;
}

let cached: Env | undefined;

/**
 * Loads `.env` (app dir first, then the monorepo root) and validates it.
 * Throws on invalid config so the process crashes fast at boot.
 */
export function getEnv(): Env {
  if (cached) return cached;
  const candidates = [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')];
  const paths = candidates.filter((p) => existsSync(p));
  if (paths.length > 0)
    loadDotenv({ path: paths, quiet: true } as Parameters<typeof loadDotenv>[0]);
  cached = parseEnv(process.env);
  return cached;
}
