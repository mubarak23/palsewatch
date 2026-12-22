import { AlertChannelType } from '@pulsewatch/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import type * as Sonner from 'sonner';
import { vi } from 'vitest';
import { db } from '@/mocks/db';
import { server } from '@/mocks/node';
import { resetNavigation } from '@/test/next-navigation';
import { renderWithProviders } from '@/test/render';
import { AlertsView } from './alerts-view';
import { maskDestination } from './format';

vi.mock('next/navigation', () => import('@/test/next-navigation'));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', async (orig) => ({ ...(await orig<typeof Sonner>()), toast }));

beforeEach(() => {
  resetNavigation('/alerts');
  toast.success.mockReset();
  toast.error.mockReset();
});

const card = async (name: string) =>
  (await screen.findByRole('heading', { name })).closest('[data-slot="card"]') as HTMLElement;

describe('maskDestination', () => {
  it('shows only the host of webhook URLs, full email addresses', () => {
    expect(
      maskDestination({
        type: AlertChannelType.WEBHOOK,
        destination: 'https://hooks.slack.com/services/T0/B0/secret?x=1',
      }),
    ).toBe('hooks.slack.com/…');
    expect(
      maskDestination({ type: AlertChannelType.WEBHOOK, destination: 'https://h.example.com/' }),
    ).toBe('h.example.com');
    expect(maskDestination({ type: AlertChannelType.EMAIL, destination: 'ops@example.com' })).toBe(
      'ops@example.com',
    );
  });
});

describe('AlertsView', () => {
  it('renders a card per channel with a masked webhook and event chips', async () => {
    renderWithProviders(<AlertsView />);
    const slack = await card('Slack #alerts');
    expect(within(slack).getByText('hooks.slack.example.com/…')).toBeInTheDocument();
    expect(slack).not.toHaveTextContent('XXXXXXXX');
    expect(within(slack).getByText('Monitor down')).toBeInTheDocument();
    expect(within(slack).queryByText('SSL expiring')).not.toBeInTheDocument();
    expect(within(await card('On-call email')).getByText('ops@example.com')).toBeInTheDocument();
  });

  it('shows the empty state without channels', async () => {
    server.use(http.get('*/api/alerts/channels', () => HttpResponse.json([])));
    renderWithProviders(<AlertsView />);
    expect(await screen.findByText('No alert channels yet')).toBeInTheDocument();
  });

  it('the enable switch flips at once and rolls back with a toast on error', async () => {
    server.use(
      http.patch('*/api/alerts/channels/:id', async () => {
        await delay(50);
        return HttpResponse.json({ statusCode: 500, error: 'x', message: 'boom' }, { status: 500 });
      }),
    );
    renderWithProviders(<AlertsView />);
    const toggle = within(await card('Slack #alerts')).getByRole('switch', {
      name: 'Disable Slack #alerts',
    });
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(toast.error).toHaveBeenCalledWith('Could not disable Slack #alerts', expect.anything());
  });

  it('Test queues a notification with a toast', async () => {
    renderWithProviders(<AlertsView />);
    fireEvent.click(within(await card('On-call email')).getByRole('button', { name: /test/i }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Test notification queued', {
        description: 'Sending to On-call email',
      }),
    );
  });

  it('History opens the delivery history for that channel', async () => {
    renderWithProviders(<AlertsView />);
    fireEvent.click(within(await card('Slack #alerts')).getByRole('button', { name: /history/i }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Slack #alerts')).toBeInTheDocument();
    const expected = db.current.deliveries.filter(
      (d) => d.channelId === db.current.channels[1]!.id,
    );
    await waitFor(() =>
      expect(within(sheet).getAllByRole('row').length).toBe(Math.min(expected.length, 10) + 1),
    );
  });

  it('adding a webhook validates https and maps a 422 to the destination field', async () => {
    renderWithProviders(<AlertsView />);
    fireEvent.click(await screen.findByRole('button', { name: /add channel/i }));
    const dialog = await screen.findByRole('dialog');

    // Switch the type to Webhook.
    fireEvent.click(within(dialog).getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Webhook' }));
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Pager' } });
    const destination = within(dialog).getByLabelText('Webhook URL');

    fireEvent.change(destination, { target: { value: 'http://hooks.example.com/x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add channel' }));
    expect(await within(dialog).findByText('Webhook URL must use https://')).toBeInTheDocument();

    fireEvent.change(destination, { target: { value: 'https://10.0.0.5/hook' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add channel' }));
    expect(
      await within(dialog).findByText('This URL points to a private or disallowed address.'),
    ).toBeInTheDocument();
  });

  it('adding an email channel closes the dialog and shows the new card', async () => {
    renderWithProviders(<AlertsView />);
    fireEvent.click(await screen.findByRole('button', { name: /add channel/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Founders' } });
    fireEvent.change(within(dialog).getByLabelText('Email address'), {
      target: { value: 'founders@example.com' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add channel' }));
    expect(await card('Founders')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('delete asks for confirmation and removes the card', async () => {
    renderWithProviders(<AlertsView />);
    fireEvent.click(
      within(await card('On-call email')).getByRole('button', { name: 'Delete On-call email' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Delete channel' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'On-call email' })).not.toBeInTheDocument(),
    );
  });
});
