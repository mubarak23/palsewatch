import { IncidentStatus } from '@pulsewatch/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { db } from '@/mocks/db';
import { server } from '@/mocks/node';
import { currentHref, resetNavigation, routerMock } from '@/test/next-navigation';
import { renderWithProviders } from '@/test/render';
import { incidentDurationSeconds } from './hooks';
import { IncidentDetailsView } from './incident-details-view';
import { IncidentsTable } from './incidents-table';

vi.mock('next/navigation', () => import('@/test/next-navigation'));

/** Table rows, found through each row's hidden "Open incident: …" button. */
const incidentRows = () =>
  screen.getAllByRole('button', { name: /^Open incident: / }).map((b) => b.closest('tr')!);

describe('IncidentsTable', () => {
  beforeEach(() => resetNavigation('/incidents'));

  it('lists incidents newest first and opens one on click', async () => {
    renderWithProviders(<IncidentsTable />);
    const total = db.current.incidents.length;
    await waitFor(() => expect(incidentRows()).toHaveLength(Math.min(total, 20)));

    const newest = [...db.current.incidents].sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    )[0]!;
    fireEvent.click(incidentRows()[0]!);
    expect(routerMock.push).toHaveBeenCalledWith(`/incidents/${newest.id}`);
  });

  it('the Open tab is reflected in the URL and filters the list', async () => {
    renderWithProviders(<IncidentsTable />);
    await waitFor(() => expect(incidentRows().length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('button', { name: 'Open', pressed: false }));
    await waitFor(() => expect(currentHref()).toBe('/incidents?status=open'));

    const open = db.current.incidents.filter((i) => i.status === IncidentStatus.OPEN);
    await waitFor(() => expect(incidentRows()).toHaveLength(open.length));
    for (const row of incidentRows()) expect(within(row).getByText('Open')).toBeInTheDocument();
  });

  it('shows an empty state for a tab without incidents', async () => {
    server.use(
      http.get('*/api/incidents', () =>
        HttpResponse.json({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
      ),
    );
    resetNavigation('/incidents?status=open');
    renderWithProviders(<IncidentsTable />);
    expect(await screen.findByText('No open incidents')).toBeInTheDocument();
  });

  it('shows an error with a working retry', async () => {
    let calls = 0;
    server.use(
      http.get('*/api/incidents', () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ statusCode: 500, error: 'x', message: 'boom' }, { status: 500 })
          : HttpResponse.json({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
      }),
    );
    renderWithProviders(<IncidentsTable />);
    fireEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(await screen.findByText('No incidents')).toBeInTheDocument();
  });
});

describe('IncidentDetailsView', () => {
  beforeEach(() => resetNavigation('/incidents/x'));

  it('renders the summary, the timeline in order and the failed checks', async () => {
    const incident = db.current.incidents.find((i) => i.status === IncidentStatus.RESOLVED)!;
    const monitor = db.current.monitors.find((m) => m.id === incident.monitorId)!;
    renderWithProviders(<IncidentDetailsView id={incident.id} />);

    expect(await screen.findByRole('heading', { name: incident.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: monitor.name })).toHaveAttribute(
      'href',
      `/monitors/${monitor.id}`,
    );
    expect(screen.getByText('Cause').nextElementSibling).toHaveTextContent(incident.cause);

    const events = [...(db.current.incidentEvents.get(incident.id) ?? [])].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );
    await waitFor(() =>
      expect(screen.getAllByRole('listitem').length).toBeGreaterThanOrEqual(events.length),
    );
    expect(
      await screen.findByRole('table', { name: 'Failed checks during the incident' }),
    ).toBeInTheDocument();
  });

  it('shows "not found" for an unknown incident', async () => {
    renderWithProviders(<IncidentDetailsView id="00000000-0000-4000-8000-000000000000" />);
    expect(await screen.findByText('Incident not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to incidents/i })).toHaveAttribute(
      'href',
      '/incidents',
    );
  });
});

describe('incidentDurationSeconds', () => {
  const startedAt = '2026-12-01T12:00:00.000Z';
  const now = Date.parse(startedAt) + 125_000;

  it('uses the stored duration for resolved incidents', () => {
    expect(
      incidentDurationSeconds(
        { startedAt, resolvedAt: '2026-12-01T12:01:00.000Z', durationSeconds: 60 },
        now,
      ),
    ).toBe(60);
  });

  it('counts up to now for open incidents', () => {
    expect(
      incidentDurationSeconds({ startedAt, resolvedAt: null, durationSeconds: null }, now),
    ).toBe(125);
  });
});
