import type { AuthResponse, ChangePasswordInput, UserDto } from '@pulsewatch/shared';
import { apiFetch } from '@/lib/api-client';

export const accountApi = {
  me: () => apiFetch<AuthResponse>('/auth/me'),
  changePassword: (body: ChangePasswordInput) =>
    apiFetch<UserDto>('/auth/me/password', { method: 'PATCH', body }),
};
