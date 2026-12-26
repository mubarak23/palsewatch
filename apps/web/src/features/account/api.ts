import type {
  AuthResponse,
  ChangePasswordInput,
  UpdateProfileInput,
  UserDto,
} from '@pulsewatch/shared';
import { apiFetch } from '@/lib/api-client';

export const accountApi = {
  me: () => apiFetch<AuthResponse>('/auth/me'),
  changePassword: (body: ChangePasswordInput) =>
    apiFetch<UserDto>('/auth/me/password', { method: 'PATCH', body }),
  updateProfile: (body: UpdateProfileInput) =>
    apiFetch<UserDto>('/auth/me/profile', { method: 'PATCH', body }),
};
