/**
 * Demo data for local development and screenshots (spec §12):
 *   pnpm --filter api seed
 * Creates demo@pulsewatch.dev / Password123 with 4 monitors, 30 days of synthetic checks
 * (every 5 minutes, so every metrics range is filled), one resolved incident and one open incident. Re-running replaces the
 * demo account; nothing else is touched. Refuses to run in production.
 */
import 'reflect-metadata';
import {
  CheckErrorType,
  CheckResult,
  IncidentEventType,
  IncidentSeverity,
  IncidentStatus,
  MonitorStatus,
} from '@pulsewatch/shared';
import * as argon2 from 'argon2';
import { DataSource, type EntityManager } from 'typeorm';
import { getEnv } from './config/env';
import { buildDataSourceOptions } from './config/typeorm.config';
import {
  Incident,
  IncidentEvent,
  Monitor,
  MonitorCheck,
  User,
  Workspace,
} from './database/entities';
import { generateSlug } from './workspaces/slug';

export const DEMO_EMAIL = 'demo@pulsewatch.dev';
export const DEMO_PASSWORD = 'Password123';

const STEP_MS = 5 * 60_000;
const DAYS = 30; // = the maximum CHECK_RETENTION_DAYS
const POINTS = (DAYS * 24 * 60 * 60_000) / STEP_MS; // 8640 checks per monitor
const MAJOR_AFTER_MS = 15 * 60_000;

/** Deterministic PRNG so every seed looks the same. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Outage {
  /** Grid index (0 = latest check) of the first failed check. */
  fromIndex: number;
  /** Grid index of the last failed check (0 = still failing). */
  toIndex: number;
  errorType: CheckErrorType;
  message: string;
  httpStatus: number | null;
}

interface DemoMonitor {
  name: string;
  url: string;
  intervalSeconds: number;
  baseMs: number;
  jitterMs: number;
  outage?: Outage;
}

const DEMO_MONITORS: DemoMonitor[] = [
  {
    name: 'httpbin Status',
    url: 'https://httpbin.org/status/200',
    intervalSeconds: 60,
    baseMs: 180,
    jitterMs: 60,
  },
  {
    name: 'JSONPlaceholder Posts',
    url: 'https://jsonplaceholder.typicode.com/posts/1',
    intervalSeconds: 300,
    baseMs: 90,
    jitterMs: 40,
    // ~2 days ago, 6 failed checks: resolved MAJOR incident.
    outage: {
      fromIndex: 576,
      toIndex: 571,
      errorType: CheckErrorType.TIMEOUT,
      message: 'Request timed out after 10000 ms',
      httpStatus: null,
    },
  },
  {
    name: 'httpbin Delay',
    url: 'https://httpbin.org/delay/1',
    intervalSeconds: 60,
    baseMs: 1100,
    jitterMs: 150,
  },
  {
    name: 'Orders API (staging)',
    url: 'https://httpbin.org/status/503',
    intervalSeconds: 60,
    baseMs: 240,
    jitterMs: 80,
    // Failing for the last 3 checks: open incident.
    outage: {
      fromIndex: 2,
      toIndex: 0,
      errorType: CheckErrorType.UNEXPECTED_STATUS,
      message: 'Expected 200, got 503',
      httpStatus: 503,
    },
  },
];

async function seedMonitor(
  tx: EntityManager,
  workspaceId: string,
  demo: DemoMonitor,
  latest: number,
  random: () => number,
): Promise<void> {
  const timeAt = (index: number) => new Date(latest - index * STEP_MS);
  const failing = (i: number) =>
    !!demo.outage && i <= demo.outage.fromIndex && i >= demo.outage.toIndex;

  const checks: Partial<MonitorCheck>[] = [];
  for (let i = POINTS - 1; i >= 0; i--) {
    const responseTimeMs = Math.round(demo.baseMs + (random() - 0.5) * 2 * demo.jitterMs);
    if (failing(i)) {
      const o = demo.outage!;
      checks.push({
        result: CheckResult.FAILURE,
        httpStatus: o.httpStatus,
        responseTimeMs: o.errorType === CheckErrorType.TIMEOUT ? 10000 : responseTimeMs,
        errorType: o.errorType,
        errorMessage: o.message,
        diagnostics: { redirectChain: [], resolvedIp: '203.0.113.10' },
        checkedAt: timeAt(i),
      });
    } else {
      checks.push({
        result: CheckResult.SUCCESS,
        httpStatus: 200,
        responseTimeMs,
        checkedAt: timeAt(i),
      });
    }
  }

  const last = checks[checks.length - 1]!;
  const down = last.result === CheckResult.FAILURE;
  const trailing = checks.length - 1 - checks.findLastIndex((c) => c.result !== last.result);

  const monitor = await tx.getRepository(Monitor).save({
    workspaceId,
    name: demo.name,
    url: demo.url,
    intervalSeconds: demo.intervalSeconds,
    status: down ? MonitorStatus.DOWN : MonitorStatus.UP,
    consecutiveFailures: down ? trailing : 0,
    consecutiveSuccesses: down ? 0 : trailing,
    lastCheckedAt: last.checkedAt!,
    lastResponseTimeMs: last.responseTimeMs!,
    lastHttpStatus: last.httpStatus ?? null,
  });

  const repo = tx.getRepository(MonitorCheck);
  for (let i = 0; i < checks.length; i += 500) {
    await repo.insert(checks.slice(i, i + 500).map((c) => ({ ...c, monitorId: monitor.id })));
  }

  if (demo.outage) await seedIncident(tx, monitor, demo.outage, timeAt);
}

async function seedIncident(
  tx: EntityManager,
  monitor: Monitor,
  outage: Outage,
  timeAt: (index: number) => Date,
): Promise<void> {
  const startedAt = timeAt(outage.fromIndex);
  const confirmedAt = timeAt(outage.fromIndex - 1);
  const open = outage.toIndex === 0;
  // Resolved after two consecutive successes (spec §9 recovery threshold).
  const resolvedAt = open ? null : timeAt(outage.toIndex - 2);
  const endMs = (resolvedAt ?? new Date()).getTime();

  const incident = await tx.getRepository(Incident).save({
    monitorId: monitor.id,
    workspaceId: monitor.workspaceId,
    title: `${monitor.name} is down`,
    status: open ? IncidentStatus.OPEN : IncidentStatus.RESOLVED,
    severity:
      endMs - startedAt.getTime() > MAJOR_AFTER_MS
        ? IncidentSeverity.MAJOR
        : IncidentSeverity.MINOR,
    cause: outage.message,
    startedAt,
    resolvedAt,
    durationSeconds: resolvedAt
      ? Math.round((resolvedAt.getTime() - startedAt.getTime()) / 1000)
      : null,
  });

  const events: Pick<IncidentEvent, 'eventType' | 'message' | 'createdAt'>[] = [
    { eventType: IncidentEventType.CHECK_FAILED, message: outage.message, createdAt: startedAt },
    {
      eventType: IncidentEventType.FAILURE_CONFIRMED,
      message: '2 consecutive failed checks',
      createdAt: confirmedAt,
    },
    {
      eventType: IncidentEventType.INCIDENT_OPENED,
      message: `Incident opened: ${outage.message}`,
      createdAt: confirmedAt,
    },
  ];
  if (resolvedAt) {
    events.push(
      {
        eventType: IncidentEventType.SERVICE_RECOVERED,
        message: 'Check succeeded',
        createdAt: timeAt(outage.toIndex - 1),
      },
      {
        eventType: IncidentEventType.INCIDENT_RESOLVED,
        message: 'Incident resolved after 2 consecutive successful checks',
        createdAt: resolvedAt,
      },
    );
  }
  await tx
    .getRepository(IncidentEvent)
    .insert(events.map((e) => ({ ...e, incidentId: incident.id })));
}

export async function seed(dataSource: DataSource, now = Date.now()): Promise<void> {
  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });
  const random = mulberry32(42);
  const latest = now - 30_000; // last check 30 s ago

  await dataSource.transaction(async (tx) => {
    await tx.getRepository(User).delete({ email: DEMO_EMAIL }); // cascades to all demo data
    const user = await tx
      .getRepository(User)
      .save({ name: 'Demo User', email: DEMO_EMAIL, passwordHash });
    const workspace = await tx.getRepository(Workspace).save({
      name: 'Demo Workspace',
      slug: generateSlug('demo'),
      ownerId: user.id,
    });
    for (const demo of DEMO_MONITORS) {
      await seedMonitor(tx, workspace.id, demo, latest, random);
    }
  });
}

async function main(): Promise<void> {
  const env = getEnv();
  if (env.NODE_ENV === 'production') throw new Error('Refusing to seed a production database');
  const dataSource = await new DataSource({
    ...buildDataSourceOptions(env),
    logging: ['error'],
  }).initialize();
  try {
    await seed(dataSource);
    console.log(
      `Seeded ${DEMO_MONITORS.length} monitors with ${DAYS} days of checks.\n` +
        `Log in as ${DEMO_EMAIL} / ${DEMO_PASSWORD}`,
    );
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
