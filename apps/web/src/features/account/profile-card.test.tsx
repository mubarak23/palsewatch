import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import type * as Sonner from 'sonner';
import { vi } from 'vitest';
import { db } from '@/mocks/db';
import { server } from '@/mocks/node';
import { api, errorResponse } from '@/mocks/utils';
import { renderWithProviders } from '@/test/render';
import { ProfileCard } from './profile-card';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', async (orig) => ({ ...(await orig<typeof Sonner>()), toast }));

beforeEach(() => toast.success.mockReset());

const currentUser = () => db.current.users.find((u) => u.id === db.current.currentUserId)!;

describe('ProfileCard', () => {
  it('shows the signed-in user’s name and email', async () => {
    renderWithProviders(<ProfileCard />);
    expect(await screen.findByLabelText('Name')).toHaveValue('Demo User');
    expect(screen.getByLabelText('Email')).toHaveValue(currentUser().email);
  });

  it('saves the new name through the API', async () => {
    renderWithProviders(<ProfileCard />);
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: ' Ada King ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Profile saved'));
    expect(currentUser().name).toBe('Ada King');
    // The form now matches the saved name, so Save is disabled again.
    expect(screen.getByLabelText('Name')).toHaveValue('Ada King');
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();
  });

  it('shows a server field error under the name', async () => {
    server.use(
      http.patch(api('/auth/me/profile'), () =>
        errorResponse(400, 'Validation failed', [{ field: 'name', message: 'Name is taken' }]),
      ),
    );
    renderWithProviders(<ProfileCard />);
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Ada King' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('Name is taken')).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
