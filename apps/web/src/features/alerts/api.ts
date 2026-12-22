import type {
  AlertChannelDto,
  AlertDeliveryDto,
  CreateAlertChannelInput,
  Paginated,
  UpdateAlertChannelInput,
} from '@pulsewatch/shared';
import { apiFetch } from '@/lib/api-client';

export const alertsApi = {
  channels: () => apiFetch<AlertChannelDto[]>('/alerts/channels'),
  create: (body: CreateAlertChannelInput) =>
    apiFetch<AlertChannelDto>('/alerts/channels', { method: 'POST', body }),
  update: (id: string, body: UpdateAlertChannelInput) =>
    apiFetch<AlertChannelDto>(`/alerts/channels/${id}`, { method: 'PATCH', body }),
  remove: (id: string) => apiFetch<void>(`/alerts/channels/${id}`, { method: 'DELETE' }),
  test: (id: string) =>
    apiFetch<{ queued: boolean }>(`/alerts/channels/${id}/test`, { method: 'POST' }),
  deliveries: (id: string, query: { page: number; limit: number }) =>
    apiFetch<Paginated<AlertDeliveryDto>>(`/alerts/channels/${id}/deliveries`, {
      query: { ...query },
    }),
};
