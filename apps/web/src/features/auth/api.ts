import type { AuthResponse, LoginInput, RegisterInput } from '@pulsewatch/shared';
import { apiFetch } from '@/lib/api-client';

export const authApi = {
  me: () => apiFetch<AuthResponse>('/auth/me'),
  login: (body: LoginInput) => apiFetch<AuthResponse>('/auth/login', { method: 'POST', body }),
  register: (body: RegisterInput) =>
    apiFetch<AuthResponse>('/auth/register', { method: 'POST', body }),
  logout: () => apiFetch<void>('/auth/logout', { method: 'POST' }),
};
