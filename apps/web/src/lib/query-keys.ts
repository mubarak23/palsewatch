import type { DashboardRange, MetricsRange, MonitorListQuery } from '@pulsewatch/shared';

type Params = Record<string, unknown>;

/** Centralized TanStack Query keys (spec §10.2). */
export const qk = {
  health: ['health'] as const,
  me: ['me'] as const,
  monitors: {
    all: ['monitors'] as const,
    lists: ['monitors', 'list'] as const,
    list: (params: MonitorListQuery) => ['monitors', 'list', params] as const,
    detail: (id: string) => ['monitors', 'detail', id] as const,
    metrics: (id: string, range: MetricsRange) => ['monitors', id, 'metrics', range] as const,
    checks: (id: string, params: Params) => ['monitors', id, 'checks', params] as const,
    uptime: (id: string) => ['monitors', id, 'uptime'] as const,
  },
  incidents: {
    all: ['incidents'] as const,
    list: (params: Params) => ['incidents', 'list', params] as const,
    detail: (id: string) => ['incidents', 'detail', id] as const,
    events: (id: string) => ['incidents', id, 'events'] as const,
  },
  dashboard: {
    all: ['dashboard'] as const,
    overview: (range: DashboardRange) => ['dashboard', 'overview', range] as const,
    responseTimes: (range: DashboardRange) => ['dashboard', 'response-times', range] as const,
    recentIncidents: ['dashboard', 'recent-incidents'] as const,
    latestChecks: ['dashboard', 'latest-checks'] as const,
  },
  alerts: {
    channels: ['alerts', 'channels'] as const,
    deliveries: (id: string, params: Params) => ['alerts', 'deliveries', id, params] as const,
  },
};
