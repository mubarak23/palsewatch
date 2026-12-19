import { MonitorStatus, type MonitorDto } from '@pulsewatch/shared';
import { handlers, partialHandlers } from '.';
import { overviewFromMonitors } from './pending';

function handlerKeys(list: typeof handlers) {
  return list.map((h) => {
    const info = h.info as { method?: string; path?: string };
    return `${info.method} ${String(info.path).replace('*/api', '')}`;
  });
}

describe('partial mocking (NEXT_PUBLIC_API_MOCKING=partial)', () => {
  const partial = handlerKeys(partialHandlers);

  it.each([
    'POST /auth/register',
    'POST /auth/login',
    'POST /auth/logout',
    'GET /auth/me',
    'PATCH /auth/me',
    'PATCH /workspace',
    'GET /monitors',
    'POST /monitors',
    'GET /monitors/:id',
    'PATCH /monitors/:id',
    'DELETE /monitors/:id',
    'POST /monitors/:id/pause',
    'POST /monitors/:id/resume',
    'POST /monitors/:id/check-now',
    'GET /monitors/:id/checks',
    'GET /monitors/:id/checks/:checkId',
  ])('passes %s through to the real API', (route) => {
    expect(partial).not.toContain(route);
  });

  it.each([
    'GET /monitors/:id/metrics',
    'GET /monitors/:id/uptime',
    'GET /dashboard/overview',
    'GET /dashboard/latest-checks',
    'GET /incidents',
    'GET /alerts/channels',
    'GET /public/status/:slug',
  ])('still mocks %s (not implemented by the API yet)', (route) => {
    expect(partial).toContain(route);
  });

  it('mocks every route the full mock does, except the real ones', () => {
    const full = new Set(handlerKeys(handlers));
    for (const route of partial) expect(full.has(route)).toBe(true);
  });
});

describe('overviewFromMonitors', () => {
  const monitor = (over: Partial<MonitorDto>): MonitorDto =>
    ({
      status: MonitorStatus.UP,
      uptimePercentage: null,
      responseTimeMs: null,
      openIncidentId: null,
      ...over,
    }) as MonitorDto;

  it('summarizes the real monitors', () => {
    expect(
      overviewFromMonitors([
        monitor({ uptimePercentage: 100, responseTimeMs: 100 }),
        monitor({ uptimePercentage: 99.5, responseTimeMs: 300 }),
        monitor({
          status: MonitorStatus.DOWN,
          uptimePercentage: 98.96,
          responseTimeMs: 500,
          openIncidentId: 'i1',
        }),
        monitor({ status: MonitorStatus.PAUSED }),
        monitor({ status: MonitorStatus.PENDING }),
      ]),
    ).toEqual({
      totalMonitors: 5,
      upMonitors: 2,
      downMonitors: 1,
      pausedMonitors: 1,
      uptimePercentage: 99.49,
      openIncidents: 1,
      avgResponseTimeMs: 300,
    });
  });

  it('returns nulls when nothing has been checked', () => {
    expect(overviewFromMonitors([])).toMatchObject({
      totalMonitors: 0,
      uptimePercentage: null,
      avgResponseTimeMs: null,
    });
  });
});
