import type {
  DashboardOverviewDto,
  DashboardRange,
  DashboardResponseTimesDto,
  IncidentListItemDto,
  LatestCheckDto,
} from '@pulsewatch/shared';
import { apiFetch } from '@/lib/api-client';

export const dashboardApi = {
  overview: (range: DashboardRange) =>
    apiFetch<DashboardOverviewDto>('/dashboard/overview', { query: { range } }),
  responseTimes: (range: DashboardRange) =>
    apiFetch<DashboardResponseTimesDto>('/dashboard/response-times', { query: { range } }),
  recentIncidents: (limit = 5) =>
    apiFetch<IncidentListItemDto[]>('/dashboard/recent-incidents', { query: { limit } }),
  latestChecks: (limit = 10) =>
    apiFetch<LatestCheckDto[]>('/dashboard/latest-checks', { query: { limit } }),
};
