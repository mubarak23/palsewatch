import { fireEvent, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { setMockMode } from '@/mocks/mode';
import { server } from '@/mocks/node';
import { currentHref, resetNavigation } from '@/test/next-navigation';
import { renderWithProviders } from '@/test/render';
import { DashboardView } from './dashboard-view';

vi.mock('next/navigation', () => import('@/test/next-navigation'));

beforeEach(() => resetNavigation('/dashboard'));

function statValue(label: string) {
  const card = screen.getByText(label).closest('[data-slot="card"]') as HTMLElement;
  return within(card);
}

describe('Dashboard', () => {
  it('renders stats from the API', async () => {
    renderWithProviders(<DashboardView />);
    expect(await screen.findByText('5/8')).toBeInTheDocument();
    expect(statValue('Total monitors').getByText('8')).toBeInTheDocument();
    expect(statValue('Open incidents').getByText('1')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Open Payment API' })).toBeInTheDocument();
    expect(await screen.findByText('Payment API is down')).toBeInTheDocument();
  });

  it('syncs the range to the URL', async () => {
    renderWithProviders(<DashboardView />);
    await screen.findByText('5/8');
    fireEvent.click(screen.getByRole('button', { name: '7d' }));
    expect(currentHref()).toBe('/dashboard?range=7d');
    expect(await screen.findByText('Uptime (7d)')).toBeInTheDocument();
  });

  it('shows the empty state when there are no monitors', async () => {
    setMockMode('empty');
    renderWithProviders(<DashboardView />);
    expect(await screen.findByText('Monitor your first API')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /new monitor/i })[0]).toHaveAttribute(
      'href',
      '/monitors/new',
    );
  });

  it('a failing widget shows an inline error and Retry refetches it', async () => {
    server.use(
      http.get(
        '*/api/dashboard/recent-incidents',
        () => HttpResponse.json({ statusCode: 500, error: 'x', message: 'x' }, { status: 500 }),
        { once: true },
      ),
    );
    renderWithProviders(<DashboardView />);
    const error = await screen.findByText('Could not load incidents.');
    // Other widgets still render.
    expect(await screen.findByText('5/8')).toBeInTheDocument();

    fireEvent.click(
      within(error.closest('[role="alert"]') as HTMLElement).getByRole('button', {
        name: /retry/i,
      }),
    );
    expect(await screen.findByText('Payment API is down')).toBeInTheDocument();
  });
});
