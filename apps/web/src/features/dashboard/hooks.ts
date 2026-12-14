'use client';

import type { DashboardRange } from '@pulsewatch/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { qk } from '@/lib/query-keys';
import { dashboardApi } from './api';

export function useDashboardOverview(range: DashboardRange) {
  return useQuery({
    queryKey: qk.dashboard.overview(range),
    queryFn: () => dashboardApi.overview(range),
    placeholderData: keepPreviousData,
  });
}

export function useResponseTimes(range: DashboardRange) {
  return useQuery({
    queryKey: qk.dashboard.responseTimes(range),
    queryFn: () => dashboardApi.responseTimes(range),
    placeholderData: keepPreviousData,
  });
}

export function useRecentIncidents() {
  return useQuery({
    queryKey: qk.dashboard.recentIncidents,
    queryFn: () => dashboardApi.recentIncidents(5),
  });
}

export function useLatestChecks() {
  return useQuery({
    queryKey: qk.dashboard.latestChecks,
    queryFn: () => dashboardApi.latestChecks(10),
  });
}
