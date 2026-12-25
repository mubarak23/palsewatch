import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { resetNavigation, routerMock } from '@/test/next-navigation';
import { renderWithProviders } from '@/test/render';
import { accountApi } from './api';
import { PasswordForm } from './password-form';
import { ProfileForm } from './profile-form';

vi.mock('next/navigation', () => import('@/test/next-navigation'));
vi.mock('./api', () => ({ accountApi: { changePassword: vi.fn() } }));
const changePassword = vi.mocked(accountApi.changePassword);
const user = { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com' };

describe('ProfileForm', () => {
  const setup = (onSubmit = vi.fn().mockResolvedValue(undefined)) => {
    render(<ProfileForm name="Ada Lovelace" email="ada@example.com" onSubmit={onSubmit} />);
    return {
      onSubmit,
      name: screen.getByLabelText('Name'),
      save: screen.getByRole('button', { name: 'Save profile' }),
    };
  };

  it('shows the name and a read-only email, and enables Save only after an edit', () => {
    const { name, save } = setup();
    expect(name).toHaveValue('Ada Lovelace');
    expect(screen.getByLabelText('Email')).toHaveValue('ada@example.com');
    expect(screen.getByLabelText('Email')).toBeDisabled();
    expect(save).toBeDisabled();
    fireEvent.change(name, { target: { value: 'Ada King' } });
    expect(save).toBeEnabled();
  });

  it('submits the trimmed name', async () => {
    const { onSubmit, name, save } = setup();
    fireEvent.change(name, { target: { value: '  Ada King ' } });
    fireEvent.click(save);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ name: 'Ada King' }));
  });

  it('requires a name', async () => {
    const { onSubmit, name, save } = setup();
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.click(save);
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows server field errors under the field, and other errors in an alert', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(400, 'Bad', [{ field: 'name', message: 'Too fancy' }]))
      .mockRejectedValueOnce(new ApiError(409, 'Something clashed'));
    const { name, save } = setup(onSubmit);
    fireEvent.change(name, { target: { value: 'Ada King' } });
    fireEvent.click(save);
    expect(await screen.findByText('Too fancy')).toBeInTheDocument();
    fireEvent.click(save);
    expect(await screen.findByRole('alert')).toHaveTextContent('Something clashed');
  });
});

describe('PasswordForm', () => {
  beforeEach(() => {
    changePassword.mockReset();
    resetNavigation('/settings');
  });

  const fill = (current: string, next: string, confirm: string) => {
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: current } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: next } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: confirm } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  };

  it('sends only the API fields, then goes to the dashboard', async () => {
    changePassword.mockResolvedValue(user);
    renderWithProviders(<PasswordForm />);
    fill('Password123', 'NewPassword456', 'NewPassword456');
    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/dashboard'));
    expect(changePassword.mock.calls[0]?.[0]).toEqual({
      currentPassword: 'Password123',
      newPassword: 'NewPassword456',
    });
  });

  it('validates before submitting', async () => {
    renderWithProviders(<PasswordForm />);
    fill('', 'short', 'other');
    expect(await screen.findByText('Current password is required')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 8 characters')).toBeInTheDocument();
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('rejects reusing the current password', async () => {
    renderWithProviders(<PasswordForm />);
    fill('Password123', 'Password123', 'Password123');
    expect(
      await screen.findByText('New password must be different from the current one'),
    ).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('shows a wrong current password under that field only, and stays on the page', async () => {
    const message = 'Current password is incorrect';
    changePassword.mockRejectedValue(
      new ApiError(400, message, [{ field: 'currentPassword', message }]),
    );
    renderWithProviders(<PasswordForm />);
    fill('nope1234', 'NewPassword456', 'NewPassword456');
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toHaveValue('NewPassword456');
    expect(routerMock.push).not.toHaveBeenCalled();
  });

  it('shows other errors in an alert', async () => {
    changePassword.mockRejectedValue(new ApiError(429, 'Too many requests'));
    renderWithProviders(<PasswordForm />);
    fill('Password123', 'NewPassword456', 'NewPassword456');
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests');
  });
});
