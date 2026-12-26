import { fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { db } from '@/mocks/db';
import { resetNavigation, routerMock } from '@/test/next-navigation';
import { renderWithProviders } from '@/test/render';
import { DangerZoneCard } from './danger-zone-card';

vi.mock('next/navigation', () => import('@/test/next-navigation'));

beforeEach(() => resetNavigation('/settings'));

describe('DangerZoneCard', () => {
  it('logs out and goes to the login page', async () => {
    renderWithProviders(<DangerZoneCard />);
    expect(screen.getByText('Danger zone')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/login'));
    expect(db.current.currentUserId).toBeNull();
  });
});
