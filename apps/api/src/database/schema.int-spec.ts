import {
  AlertChannelType,
  AlertEvent,
  CheckResult,
  IncidentStatus,
  MonitorStatus,
} from '@pulsewatch/shared';
import type { DataSource } from 'typeorm';
import { createTestDataSource } from '../test/database';
import { AlertChannel, Incident, Monitor, MonitorCheck, User, Workspace } from './entities';
import { MIGRATIONS } from './migrations';

const TABLES = [
  'alert_channels',
  'alert_deliveries',
  'incident_events',
  'incidents',
  'monitor_checks',
  'monitors',
  'users',
  'workspaces',
];

let ds: DataSource;

async function publicTables(): Promise<string[]> {
  const rows: { tablename: string }[] = await ds.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'typeorm_migrations' ORDER BY tablename`,
  );
  return rows.map((r) => r.tablename);
}

async function seedMonitor(suffix: string) {
  const user = await ds.getRepository(User).save({
    name: 'Ada',
    email: `ada-${suffix}@example.com`,
    passwordHash: 'x',
  });
  const workspace = await ds.getRepository(Workspace).save({
    name: "Ada's Workspace",
    slug: `ada-${suffix}`,
    ownerId: user.id,
  });
  const monitor = await ds.getRepository(Monitor).save({
    workspaceId: workspace.id,
    name: 'Payment API',
    url: 'https://payments.example.com/health',
  });
  return { user, workspace, monitor };
}

const openIncident = (monitor: Monitor, status = IncidentStatus.OPEN) =>
  ds.getRepository(Incident).save({
    monitorId: monitor.id,
    workspaceId: monitor.workspaceId,
    title: `${monitor.name} is down`,
    status,
    cause: 'Expected 200, got 503',
    startedAt: new Date(),
  });

beforeAll(async () => {
  ds = await createTestDataSource();
  await ds.runMigrations();
});

afterAll(async () => {
  await ds?.destroy();
});

describe('initial migration', () => {
  it('creates every table', async () => {
    expect(await publicTables()).toEqual(TABLES);
  });

  it('matches the entities exactly (migration:generate would produce nothing)', async () => {
    const pending = await ds.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map((q) => q.query)).toEqual([]);
  });

  it('creates the DESC index on monitor_checks', async () => {
    const [row] = await ds.query(
      `SELECT indexdef FROM pg_indexes WHERE indexname = 'IDX_monitor_checks_monitor_id_checked_at'`,
    );
    expect(row.indexdef).toContain('(monitor_id, checked_at DESC)');
  });

  it('applies column defaults', async () => {
    const { monitor, workspace } = await seedMonitor('defaults');
    const saved = await ds.getRepository(Monitor).findOneByOrFail({ id: monitor.id });
    expect(saved).toMatchObject({
      method: 'GET',
      intervalSeconds: 60,
      timeoutMs: 10000,
      expectedStatus: 200,
      headers: {},
      alertsEnabled: true,
      showOnStatusPage: true,
      status: MonitorStatus.PENDING,
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
      lastCheckedAt: null,
    });

    const channel = await ds.getRepository(AlertChannel).save({
      workspaceId: workspace.id,
      type: AlertChannelType.EMAIL,
      name: 'On-call',
      destination: 'oncall@example.com',
    });
    const reloaded = await ds.getRepository(AlertChannel).findOneByOrFail({ id: channel.id });
    expect(reloaded.events).toEqual([
      AlertEvent.MONITOR_DOWN,
      AlertEvent.MONITOR_RECOVERED,
      AlertEvent.SSL_EXPIRING,
    ]);
    expect(reloaded.enabled).toBe(true);
  });

  it('rejects a duplicate email', async () => {
    await seedMonitor('dup');
    await expect(
      ds
        .getRepository(User)
        .insert({ name: 'Ada', email: 'ada-dup@example.com', passwordHash: 'x' }),
    ).rejects.toMatchObject({ code: '23505' });
  });
});

describe('incidents partial unique index', () => {
  it('allows only one OPEN incident per monitor', async () => {
    const { monitor } = await seedMonitor('open');
    await openIncident(monitor);
    await expect(openIncident(monitor)).rejects.toMatchObject({
      code: '23505',
      constraint: 'UQ_incidents_monitor_id_open',
    });
  });

  it('allows any number of RESOLVED incidents next to one OPEN incident', async () => {
    const { monitor } = await seedMonitor('resolved');
    await openIncident(monitor, IncidentStatus.RESOLVED);
    await openIncident(monitor, IncidentStatus.RESOLVED);
    await openIncident(monitor);
    expect(await ds.getRepository(Incident).countBy({ monitorId: monitor.id })).toBe(3);
  });

  it('allows OPEN incidents on different monitors', async () => {
    const a = await seedMonitor('multi-a');
    const b = await seedMonitor('multi-b');
    await openIncident(a.monitor);
    await expect(openIncident(b.monitor)).resolves.toBeDefined();
  });
});

describe('cascades', () => {
  it('deleting a user removes the workspace, monitors, checks and incidents', async () => {
    const { user, workspace, monitor } = await seedMonitor('cascade');
    await ds.getRepository(MonitorCheck).save({
      monitorId: monitor.id,
      result: CheckResult.SUCCESS,
      httpStatus: 200,
      responseTimeMs: 120,
      checkedAt: new Date(),
    });
    await openIncident(monitor);

    await ds.getRepository(User).delete(user.id);

    expect(await ds.getRepository(Workspace).countBy({ id: workspace.id })).toBe(0);
    expect(await ds.getRepository(Monitor).countBy({ id: monitor.id })).toBe(0);
    expect(await ds.getRepository(MonitorCheck).countBy({ monitorId: monitor.id })).toBe(0);
    expect(await ds.getRepository(Incident).countBy({ monitorId: monitor.id })).toBe(0);
  });
});

describe('revert', () => {
  it('reverting every migration removes all tables and enum types, and they run again', async () => {
    for (let i = 0; i < MIGRATIONS.length; i++) await ds.undoLastMigration();
    expect(await publicTables()).toEqual([]);
    const types: unknown[] = await ds.query(
      `SELECT typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typtype = 'e'`,
    );
    expect(types).toEqual([]);

    await ds.runMigrations();
    expect(await publicTables()).toEqual(TABLES);
  });
});
