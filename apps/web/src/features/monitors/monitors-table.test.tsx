import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { db } from '@/mocks/db';
import { server } from '@/mocks/node';
import { currentHref, resetNavigation, routerMock } from '@/test/next-navigation';
import { renderWithProviders } from '@/test/render';
import { MonitorsTable } from './monitors-table';

vi.mock('next/navigation', () => import('@/test/next-navigation'));

beforeEach(() => resetNavigation('/monitors'));

/** The table row whose hidden "Open <name>" button is in its first cell. */
const rowFor = async (name: string) =>
  (await screen.findByRole('button', { name: `Open ${name}` })).closest('tr')!;

describe('MonitorsTable', () => {
  it('renders a row per monitor and navigates on row click', async () => {
    renderWithProviders(<MonitorsTable />);
    const row = await rowFor('Payment API');
    expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(8);
    expect(within(row).getByText('https://payments.example.com/v1/health')).toBeInTheDocument();

    fireEvent.click(row);
    expect(routerMock.push).toHaveBeenCalledWith(expect.stringMatching(/^\/monitors\/[0-9a-f-]+$/));
  });

  it('debounced search updates the URL param and filters rows', async () => {
    renderWithProviders(<MonitorsTable />);
    await rowFor('Payment API');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search by name or URL' }), {
      target: { value: 'tapnob' },
    });
    await waitFor(() => expect(currentHref()).toBe('/monitors?search=tapnob'), { timeout: 2000 });
    expect(routerMock.replace).toHaveBeenCalled(); // search uses replace, not push
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /^Open / }).map((r) => r.getAttribute('aria-label')),
      ).toEqual(['Open Tapnob API Health']),
    );
  });

  it('status filter updates the URL and filters rows', async () => {
    renderWithProviders(<MonitorsTable />);
    await rowFor('Payment API');

    fireEvent.click(screen.getByRole('button', { name: 'Down' }));
    expect(currentHref()).toBe('/monitors?status=DOWN');
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(1));
    expect(screen.getByRole('button', { name: 'Down' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sorting from a column header goes to the URL', async () => {
    renderWithProviders(<MonitorsTable />);
    await rowFor('Payment API');
    fireEvent.click(screen.getByRole('button', { name: /^Name/ }));
    expect(currentHref()).toBe('/monitors?sort=-name');
  });

  it('paginates through the URL', async () => {
    const [template] = db.current.monitors;
    for (let i = 0; i < 15; i++) {
      db.current.monitors.push({
        ...template!,
        id: `extra-${i}`,
        name: `Extra ${String(i).padStart(2, '0')}`,
      });
    }
    renderWithProviders(<MonitorsTable />);
    expect(await screen.findByText('Showing 1–20 of 23')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(currentHref()).toBe('/monitors?page=2');
    expect(await screen.findByText('Showing 21–23 of 23')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(3);
  });

  it('pauses optimistically and rolls back with a toast on a 500', async () => {
    server.use(
      http.post('*/api/monitors/:id/pause', async () => {
        await delay(100);
        return HttpResponse.json(
          { statusCode: 500, error: 'Internal Server Error', message: 'boom' },
          { status: 500 },
        );
      }),
    );
    renderWithProviders(<MonitorsTable />);
    const row = await rowFor('Auth Service');
    expect(within(row).getByText('Up')).toBeInTheDocument();

    const trigger = within(row).getByRole('button', { name: 'Actions for Auth Service' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pause' }));

    // Optimistic flip, then rollback once the request fails.
    expect(await within(await rowFor('Auth Service')).findByText('Paused')).toBeInTheDocument();
    expect(await screen.findByText('Could not pause Auth Service')).toBeInTheDocument();
    await waitFor(async () =>
      expect(within(await rowFor('Auth Service')).getByText('Up')).toBeInTheDocument(),
    );
  });

  async function openActions(name: string) {
    const trigger = within(await rowFor(name)).getByRole('button', { name: `Actions for ${name}` });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
  }

  it('resumes a paused monitor optimistically', async () => {
    renderWithProviders(<MonitorsTable />);
    const paused = db.current.monitors.find((m) => m.status === 'PAUSED')!;
    await openActions(paused.name);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Resume' }));
    expect(await within(await rowFor(paused.name)).findByText('Pending')).toBeInTheDocument();
    expect(await screen.findByText(`${paused.name} resumed`)).toBeInTheDocument();
  });

  it('deletes after confirmation, removing the row optimistically', async () => {
    server.use(
      http.delete('*/api/monitors/:id', async () => {
        await delay(100);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderWithProviders(<MonitorsTable />);
    await openActions('Auth Service');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete monitor' }));

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Open Auth Service' })).not.toBeInTheDocument(),
    );
    expect(await screen.findByText('Auth Service deleted')).toBeInTheDocument();
  });

  it('restores a deleted row with a toast when the delete fails', async () => {
    server.use(
      http.delete('*/api/monitors/:id', async () => {
        await delay(100);
        return HttpResponse.json(
          { statusCode: 500, error: 'Internal Server Error', message: 'boom' },
          { status: 500 },
        );
      }),
    );
    renderWithProviders(<MonitorsTable />);
    await openActions('Auth Service');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete monitor' }));

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Open Auth Service' })).not.toBeInTheDocument(),
    );
    expect(await screen.findByText('Could not delete Auth Service')).toBeInTheDocument();
    expect(await rowFor('Auth Service')).toBeInTheDocument();
  });

  it('shows an error state with a working retry', async () => {
    server.use(
      http.get(
        '*/api/monitors',
        () => HttpResponse.json({ statusCode: 500, error: 'x', message: 'x' }, { status: 500 }),
        {
          once: true,
        },
      ),
    );
    renderWithProviders(<MonitorsTable />);
    fireEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(await rowFor('Payment API')).toBeInTheDocument();
  });
});
