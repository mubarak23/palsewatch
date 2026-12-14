import type {
  CreateMonitorInput,
  MetricsRange,
  MonitorCheckDetailDto,
  MonitorCheckDto,
  MonitorDto,
  MonitorListQuery,
  MonitorMetricsDto,
  MonitorUptimeDto,
  Paginated,
  UpdateMonitorInput,
} from '@pulsewatch/shared';
import { apiFetch } from '@/lib/api-client';

export interface ChecksQuery {
  page?: number;
  limit?: number;
  result?: 'SUCCESS' | 'FAILURE';
}

export const monitorsApi = {
  list: (query: MonitorListQuery) =>
    apiFetch<Paginated<MonitorDto>>('/monitors', { query: { ...query } }),
  get: (id: string) => apiFetch<MonitorDto>(`/monitors/${id}`),
  create: (body: CreateMonitorInput) => apiFetch<MonitorDto>('/monitors', { method: 'POST', body }),
  update: (id: string, body: UpdateMonitorInput) =>
    apiFetch<MonitorDto>(`/monitors/${id}`, { method: 'PATCH', body }),
  remove: (id: string) => apiFetch<void>(`/monitors/${id}`, { method: 'DELETE' }),
  pause: (id: string) => apiFetch<MonitorDto>(`/monitors/${id}/pause`, { method: 'POST' }),
  resume: (id: string) => apiFetch<MonitorDto>(`/monitors/${id}/resume`, { method: 'POST' }),
  checkNow: (id: string) =>
    apiFetch<{ queued: boolean }>(`/monitors/${id}/check-now`, { method: 'POST' }),
  checks: (id: string, query: ChecksQuery) =>
    apiFetch<Paginated<MonitorCheckDto>>(`/monitors/${id}/checks`, { query: { ...query } }),
  check: (id: string, checkId: string) =>
    apiFetch<MonitorCheckDetailDto>(`/monitors/${id}/checks/${checkId}`),
  metrics: (id: string, range: MetricsRange) =>
    apiFetch<MonitorMetricsDto>(`/monitors/${id}/metrics`, { query: { range } }),
  uptime: (id: string) => apiFetch<MonitorUptimeDto>(`/monitors/${id}/uptime`),
};
