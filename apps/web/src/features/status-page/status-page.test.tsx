import {
  IncidentSeverity,
  IncidentStatus,
  MonitorStatus,
  type PublicIncidentDto,
  type PublicStatusDto,
} from '@pulsewatch/shared';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { db } from '@/mocks/db';
import { server } from '@/mocks/node';
import { renderWithProviders } from '@/test/render';
import { fetchPublicStatus, isValidSlug } from './fetch-status';
import { StatusPageView, formatUtc } from './status-page-view';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const days = (pct: number | null) =>
  Array.from({ length: 90 }, (_, i) => ({
    date: new Date(NOW - (89 - i) * 86_400_000).toISOString().slice(0, 10),
    uptimePercentage: pct,
  }));

const incident = (over: Partial<PublicIncidentDto> = {}): PublicIncidentDto => ({
  title: 'Payment API is down',
  status: IncidentStatus.RESOLVED,
  severity: IncidentSeverity.MINOR,
  startedAt: '2026-12-22T09:00:00Z',
  resolvedAt: '2026-12-22T09:15:00Z',
  durationSeconds: 900,
  ...over,
});

const page = (over: Partial<PublicStatusDto> = {}): PublicStatusDto => ({
  workspace: { name: 'Acme Inc' },
  overallStatus: 'OPERATIONAL',
  monitors: [
    { name: 'Payment API', status: MonitorStatus.UP, uptime90d: 99.95, daily: days(100) },
    { name: 'Search API', status: MonitorStatus.PAUSED, uptime90d: null, daily: days(null) },
  ],
  activeIncidents: [],
  recentIncidents: [],
  ...over,
});

const renderPage = (data: PublicStatusDto) =>
  renderWithProviders(<StatusPageView data={data} now={NOW} />);

describe('StatusPageView', () => {
  it.each([
    ['OPERATIONAL', 'All systems operational'],
    ['DEGRADED', 'Partial outage'],
    ['OUTAGE', 'Major outage'],
  ] as const)('shows the %s banner', (overallStatus, label) => {
    renderPage(page({ overallStatus }));
    expect(screen.getByRole('status')).toHaveTextContent(label);
  });

  it('lists each service with its status, uptime and a 90-day bar', () => {
    renderPage(page());
    expect(screen.getByRole('heading', { level: 1, name: 'Acme Inc' })).toBeInTheDocument();

    const services = screen.getByRole('region', { name: 'Services' });
    const rows = within(services).getAllByRole('listitem', { name: undefined });
    const payment = rows.find((r) => r.textContent?.includes('Payment API'))!;
    expect(within(payment).getByText('Up')).toBeInTheDocument();
    expect(within(payment).getByText('99.95%')).toBeInTheDocument();
    expect(
      within(payment).getByRole('list', { name: 'Daily uptime, last 90 days' }).children,
    ).toHaveLength(90);

    const search = rows.find((r) => r.textContent?.includes('Search API'))!;
    expect(within(search).getByText('Paused')).toBeInTheDocument();
    expect(within(search).getByText('—')).toBeInTheDocument();
  });

  it('shows empty states when there are no services or incidents', () => {
    renderPage(page({ monitors: [] }));
    expect(screen.getByText('No services are listed on this status page yet.')).toBeInTheDocument();
    expect(screen.getByText('No incidents in the last 14 days.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Active incidents' })).not.toBeInTheDocument();
  });

  it('puts active incidents first, then past ones, with UTC times', () => {
    renderPage(
      page({
        overallStatus: 'DEGRADED',
        activeIncidents: [
          incident({
            title: 'Search API is down',
            status: IncidentStatus.OPEN,
            severity: IncidentSeverity.MAJOR,
            startedAt: '2026-12-24T09:46:00Z',
            resolvedAt: null,
            durationSeconds: null,
          }),
        ],
        recentIncidents: [incident()],
      }),
    );

    const regions = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-labelledby'))
      .filter(Boolean); // the toaster is a region too
    expect(regions).toEqual(['active-incidents', 'services', 'incident-history']);

    const active = screen.getByRole('region', { name: 'Active incidents' });
    expect(within(active).getByText('Search API is down')).toBeInTheDocument();
    expect(within(active).getByText('Major')).toBeInTheDocument();
    expect(active).toHaveTextContent('Started Dec 24, 2026, 09:46 UTC · ongoing for 2h 14m');

    const history = screen.getByRole('region', { name: /Past incidents/ });
    expect(history).toHaveTextContent(
      'Dec 22, 2026, 09:00 UTC → Dec 22, 2026, 09:15 UTC · lasted 15m',
    );
  });
});

describe('formatUtc', () => {
  it('formats in UTC whatever the local time zone', () => {
    expect(formatUtc('2026-12-31T23:59:00Z')).toBe('Dec 31, 2026, 23:59 UTC');
    expect(formatUtc('2027-01-01T00:05:00Z')).toBe('Jan 1, 2027, 00:05 UTC');
  });
});

describe('fetchPublicStatus', () => {
  it('loads the page from the API (the mock implements the same contract)', async () => {
    const data = await fetchPublicStatus(db.current.workspace.slug);
    expect(data?.workspace.name).toBe(db.current.workspace.name);
    expect(data?.monitors.length).toBeGreaterThan(0);
    expect(JSON.stringify(data)).not.toMatch(/https?:\/\//);
  });

  it('returns null for an unknown slug or a disabled page', async () => {
    expect(await fetchPublicStatus('nobody-zz99')).toBeNull();
    db.current.workspace.statusPageEnabled = false;
    expect(await fetchPublicStatus(db.current.workspace.slug)).toBeNull();
  });

  it('returns null for a malformed slug without calling the API', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    expect(await fetchPublicStatus('../auth/me')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('throws on other API failures', async () => {
    server.use(http.get('*/api/public/status/:slug', () => HttpResponse.json({}, { status: 503 })));
    await expect(fetchPublicStatus('demo-a1b2')).rejects.toThrow('503');
  });

  it.each([
    ['demo-a1b2', true],
    ['Demo', false],
    ['a/b', false],
  ])('isValidSlug(%s) is %s', (slug, ok) => {
    expect(isValidSlug(slug)).toBe(ok);
  });
});
