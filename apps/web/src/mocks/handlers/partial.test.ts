import { handlers, partialHandlers } from '.';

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
    'GET /monitors/:id/metrics',
    'GET /monitors/:id/uptime',
    'GET /dashboard/overview',
    'GET /dashboard/response-times',
    'GET /dashboard/recent-incidents',
    'GET /dashboard/latest-checks',
    'GET /incidents',
    'GET /incidents/:id',
    'GET /incidents/:id/events',
    'GET /alerts/channels',
    'POST /alerts/channels',
    'PATCH /alerts/channels/:id',
    'DELETE /alerts/channels/:id',
    'POST /alerts/channels/:id/test',
    'GET /alerts/channels/:id/deliveries',
  ])('passes %s through to the real API', (route) => {
    expect(partial).not.toContain(route);
  });

  it.each(['GET /public/status/:slug'])(
    'still mocks %s (not implemented by the API yet)',
    (route) => {
      expect(partial).toContain(route);
    },
  );

  it('mocks every route the full mock does, except the real ones', () => {
    const full = new Set(handlerKeys(handlers));
    for (const route of partial) expect(full.has(route)).toBe(true);
  });
});
