import { IncidentStatus, MonitorStatus } from '@pulsewatch/shared';
import type { DataSource } from 'typeorm';
import { Incident, Monitor, MonitorCheck, User } from './database/entities';
import { createTestDataSource } from './test/database';
import { DEMO_EMAIL, seed } from './seed';

let ds: DataSource;

beforeAll(async () => {
  ds = await createTestDataSource();
  await ds.runMigrations();
});
afterAll(() => ds?.destroy());

describe('seed', () => {
  it('creates the demo account with populated monitors and incidents, and is re-runnable', async () => {
    await seed(ds);
    await seed(ds); // replaces, doesn't duplicate

    expect(await ds.getRepository(User).countBy({ email: DEMO_EMAIL })).toBe(1);
    const monitors = await ds.getRepository(Monitor).find();
    expect(monitors).toHaveLength(4);
    expect(await ds.getRepository(MonitorCheck).count()).toBe(4 * 2016);

    const down = monitors.filter((m) => m.status === MonitorStatus.DOWN);
    expect(down.map((m) => m.name)).toEqual(['Orders API (staging)']);
    expect(down[0]!.consecutiveFailures).toBe(3);

    const incidents = await ds.getRepository(Incident).find({ order: { startedAt: 'ASC' } });
    expect(incidents.map((i) => [i.status, i.severity])).toEqual([
      [IncidentStatus.RESOLVED, 'MAJOR'],
      [IncidentStatus.OPEN, 'MINOR'],
    ]);
    expect(incidents[0]!.durationSeconds).toBe(35 * 60); // first failure → second success;
  });
});
