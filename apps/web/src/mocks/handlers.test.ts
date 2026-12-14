import {
  type ApiErrorBody,
  type AuthResponse,
  type DashboardOverviewDto,
  type IncidentEventDto,
  type IncidentListItemDto,
  IncidentStatus,
  type MonitorDto,
  type MonitorMetricsDto,
  MonitorStatus,
  type MonitorUptimeDto,
  type Paginated,
  type PublicStatusDto,
} from '@pulsewatch/shared';
import { DEMO_CREDENTIALS } from './fixtures';
import { setMockMode } from './mode';

const BASE = 'http://localhost/api';

async function call<T>(path: string, init?: RequestInit & { json?: unknown }) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: init?.json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const body = res.status === 204 ? null : ((await res.json()) as T);
  return { status: res.status, body: body as T };
}

describe('auth', () => {
  it('returns the current session', async () => {
    const { status, body } = await call<AuthResponse>('/auth/me');
    expect(status).toBe(200);
    expect(body.user.email).toBe(DEMO_CREDENTIALS.email);
    expect(body.workspace.slug).toBeTruthy();
  });

  it('logs out, then /me is 401, then logs back in', async () => {
    expect((await call('/auth/logout', { method: 'POST' })).status).toBe(204);
    expect((await call('/auth/me')).status).toBe(401);
    expect(
      (
        await call('/auth/login', {
          method: 'POST',
          json: { email: DEMO_CREDENTIALS.email, password: 'wrong' },
        })
      ).status,
    ).toBe(401);
    const ok = await call<AuthResponse>('/auth/login', { method: 'POST', json: DEMO_CREDENTIALS });
    expect(ok.status).toBe(200);
  });

  it('rejects duplicate registration with 409 and weak passwords with 400', async () => {
    const dup = await call<ApiErrorBody>('/auth/register', {
      method: 'POST',
      json: { name: 'X', email: DEMO_CREDENTIALS.email, password: 'Password123' },
    });
    expect(dup.status).toBe(409);
    expect(dup.body.message).toBe('An account with this email already exists');

    const weak = await call<ApiErrorBody>('/auth/register', {
      method: 'POST',
      json: { name: 'X', email: 'new@example.com', password: 'short' },
    });
    expect(weak.status).toBe(400);
    expect(weak.body.details?.[0]?.field).toBe('password');
  });
});

describe('monitors', () => {
  it('lists with pagination meta', async () => {
    const { body } = await call<Paginated<MonitorDto>>('/monitors?limit=3');
    expect(body.data).toHaveLength(3);
    expect(body.meta).toMatchObject({ page: 1, limit: 3, total: 8, totalPages: 3 });
  });

  it('filters by status and searches name/url', async () => {
    const down = await call<Paginated<MonitorDto>>(`/monitors?status=${MonitorStatus.DOWN}`);
    expect(down.body.data.map((m) => m.name)).toEqual(['Payment API']);
    expect(down.body.data[0]?.openIncidentId).toBeTruthy();

    const search = await call<Paginated<MonitorDto>>('/monitors?search=TAPNOB');
    expect(search.body.data.map((m) => m.name)).toEqual(['Tapnob API Health']);
  });

  it('sorts descending with nulls last', async () => {
    const { body } = await call<Paginated<MonitorDto>>('/monitors?sort=-responseTimeMs&limit=100');
    const times = body.data.map((m) => m.responseTimeMs);
    const nonNull = times.filter((t): t is number => t !== null);
    expect(nonNull).toEqual([...nonNull].sort((a, b) => b - a));
    expect(times.at(-1)).toBeNull(); // the PENDING monitor has no checks
  });

  it('creates a monitor with defaults, and validates input', async () => {
    const created = await call<MonitorDto>('/monitors', {
      method: 'POST',
      json: { name: 'New API', url: 'https://new.example.com/health' },
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: MonitorStatus.PENDING,
      intervalSeconds: 60,
      timeoutMs: 10000,
      method: 'GET',
    });

    const invalid = await call<ApiErrorBody>('/monitors', {
      method: 'POST',
      json: { name: '', url: 'ftp://x' },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.details?.map((d) => d.field).sort()).toEqual(['name', 'url']);
  });

  it('returns 422 for private targets', async () => {
    for (const url of [
      'http://127.0.0.1/',
      'http://localhost:8080/',
      'http://10.0.0.5/',
      'http://2130706433/',
    ]) {
      const res = await call<ApiErrorBody>('/monitors', {
        method: 'POST',
        json: { name: 'x', url },
      });
      expect(res.status, url).toBe(422);
      expect(res.body.details?.[0]?.field).toBe('url');
    }
  });

  it('pauses, resumes and deletes', async () => {
    const { body } = await call<Paginated<MonitorDto>>('/monitors?search=auth');
    const id = body.data[0]!.id;
    expect((await call<MonitorDto>(`/monitors/${id}/pause`, { method: 'POST' })).body.status).toBe(
      MonitorStatus.PAUSED,
    );
    expect((await call<MonitorDto>(`/monitors/${id}/resume`, { method: 'POST' })).body.status).toBe(
      MonitorStatus.PENDING,
    );
    expect((await call(`/monitors/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await call(`/monitors/${id}`)).status).toBe(404);
  });

  it('computes metrics and a 90-day uptime series', async () => {
    const { body } = await call<Paginated<MonitorDto>>('/monitors?search=tapnob');
    const id = body.data[0]!.id;

    const metrics = (await call<MonitorMetricsDto>(`/monitors/${id}/metrics?range=24h`)).body;
    expect(metrics.totalChecks).toBe(288);
    expect(metrics.failedChecks).toBeGreaterThanOrEqual(3); // the 15-minute outage
    expect(metrics.minMs! <= metrics.avgMs!).toBe(true);
    expect(metrics.avgMs! <= metrics.p95Ms!).toBe(true);
    expect(metrics.p95Ms! <= metrics.maxMs!).toBe(true);
    expect(metrics.series.length).toBeGreaterThan(80); // 15-minute buckets over 24h

    const uptime = (await call<MonitorUptimeDto>(`/monitors/${id}/uptime`)).body;
    expect(uptime.daily).toHaveLength(90);
    expect(uptime.daily[0]?.uptimePercentage).toBeNull(); // before history starts
    expect(uptime.last24h).toBeLessThan(100);
  });
});

describe('incidents', () => {
  it('lists open incidents and returns events in ascending order', async () => {
    const open = await call<Paginated<IncidentListItemDto>>(
      `/incidents?status=${IncidentStatus.OPEN}`,
    );
    expect(open.body.data).toHaveLength(1);
    const incident = open.body.data[0]!;
    expect(incident.monitor.name).toBe('Payment API');

    const events = (await call<IncidentEventDto[]>(`/incidents/${incident.id}/events`)).body;
    const times = events.map((e) => e.createdAt);
    expect(times).toEqual([...times].sort());
    expect(events[0]?.eventType).toBe('CHECK_FAILED');
  });

  it('resolved incidents have a duration', async () => {
    const { body } = await call<Paginated<IncidentListItemDto>>(
      `/incidents?status=${IncidentStatus.RESOLVED}`,
    );
    expect(body.data.length).toBeGreaterThanOrEqual(3);
    for (const i of body.data) expect(i.durationSeconds).toBeGreaterThan(0);
  });
});

describe('dashboard + ?mock= switch', () => {
  it('summarizes monitors', async () => {
    const { body } = await call<DashboardOverviewDto>('/dashboard/overview?range=24h');
    expect(body).toMatchObject({
      totalMonitors: 8,
      downMonitors: 1,
      pausedMonitors: 1,
      openIncidents: 1,
    });
    expect(body.uptimePercentage).toBeGreaterThan(90);
  });

  it('mock=empty returns empty lists and zero summaries', async () => {
    setMockMode('empty');
    expect((await call<Paginated<MonitorDto>>('/monitors')).body.meta.total).toBe(0);
    expect((await call<DashboardOverviewDto>('/dashboard/overview')).body.totalMonitors).toBe(0);
    // auth is unaffected so the shell still renders
    expect((await call('/auth/me')).status).toBe(200);
  });

  it('mock=error returns 500 from data endpoints; also readable from the request URL', async () => {
    expect((await call('/monitors?mock=error')).status).toBe(500);
    setMockMode('error');
    expect((await call('/dashboard/latest-checks')).status).toBe(500);
  });
});

describe('public status page', () => {
  it('never exposes urls or ids, and hides monitors not on the status page', async () => {
    const slug = (await call<AuthResponse>('/auth/me')).body.workspace.slug;
    const { status, body } = await call<PublicStatusDto>(`/public/status/${slug}`);
    expect(status).toBe(200);
    expect(body.overallStatus).toBe('DEGRADED');
    expect(body.monitors.map((m) => m.name)).not.toContain('Status Page CDN');
    const raw = JSON.stringify(body);
    expect(raw).not.toMatch(/https?:\/\//);
    expect(raw).not.toMatch(/"id"/);
  });

  it('404s for an unknown slug', async () => {
    expect((await call('/public/status/nope')).status).toBe(404);
  });
});
