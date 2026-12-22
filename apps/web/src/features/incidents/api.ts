import type {
  IncidentDetailDto,
  IncidentEventDto,
  IncidentListItemDto,
  IncidentStatus,
  Paginated,
} from '@pulsewatch/shared';
import { apiFetch } from '@/lib/api-client';

export interface IncidentsQuery {
  page?: number;
  limit?: number;
  status?: IncidentStatus;
  monitorId?: string;
}

export const incidentsApi = {
  list: (query: IncidentsQuery) =>
    apiFetch<Paginated<IncidentListItemDto>>('/incidents', { query: { ...query } }),
  get: (id: string) => apiFetch<IncidentDetailDto>(`/incidents/${id}`),
  events: (id: string) => apiFetch<IncidentEventDto[]>(`/incidents/${id}/events`),
};
