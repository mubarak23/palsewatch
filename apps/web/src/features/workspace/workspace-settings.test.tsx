import { fireEvent, screen, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import type * as Sonner from 'sonner';
import { vi } from 'vitest';
import { db } from '@/mocks/db';
import { server } from '@/mocks/node';
import { renderWithProviders } from '@/test/render';
import { WorkspaceSettingsCard } from './workspace-settings-card';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', async (orig) => ({ ...(await orig<typeof Sonner>()), toast }));

beforeEach(() => {
  toast.success.mockReset();
  toast.error.mockReset();
});

describe('WorkspaceSettingsCard', () => {
  it('shows the name, the status page switch and the status page address', async () => {
    renderWithProviders(<WorkspaceSettingsCard />);
    expect(await screen.findByLabelText('Workspace name')).toHaveValue("Demo User's Workspace");
    expect(screen.getByRole('switch', { name: 'Public status page' })).toBeChecked();
    expect(screen.getByLabelText('Status page address')).toHaveValue('/status/demo-a1b2');
    expect(screen.getByRole('link', { name: /Open status page/ })).toHaveAttribute(
      'href',
      '/status/demo-a1b2',
    );
  });

  it('renames the workspace', async () => {
    renderWithProviders(<WorkspaceSettingsCard />);
    const input = await screen.findByLabelText('Workspace name');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();

    fireEvent.change(input, { target: { value: 'Acme Inc' } });
    fireEvent.click(save);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Workspace saved'));
    expect(db.current.workspace.name).toBe('Acme Inc');
  });

  it('requires a name', async () => {
    renderWithProviders(<WorkspaceSettingsCard />);
    fireEvent.change(await screen.findByLabelText('Workspace name'), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Workspace name is required')).toBeInTheDocument();
  });

  it('turns the status page off and back on', async () => {
    renderWithProviders(<WorkspaceSettingsCard />);
    const toggle = await screen.findByRole('switch', { name: 'Public status page' });

    fireEvent.click(toggle);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Status page turned off'));
    expect(db.current.workspace.statusPageEnabled).toBe(false);
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/this link shows “not found”/)).toBeInTheDocument();

    fireEvent.click(toggle);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Status page is public'));
    expect(db.current.workspace.statusPageEnabled).toBe(true);
  });

  it('shows the requested state while saving and reverts on failure', async () => {
    server.use(
      http.patch('*/api/workspace', async () => {
        await delay(50);
        return HttpResponse.json({ message: 'boom' }, { status: 500 });
      }),
    );
    renderWithProviders(<WorkspaceSettingsCard />);
    const toggle = await screen.findByRole('switch', { name: 'Public status page' });

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(toggle).toBeDisabled();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toggle).toBeChecked();
  });

  it('copies the full status page link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderWithProviders(<WorkspaceSettingsCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy status page link' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/status/demo-a1b2`),
    );
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument();
  });
});
