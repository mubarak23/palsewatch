import type {
  AlertChannelType,
  AlertEvent,
  CheckErrorType,
  CheckResult,
  DeliveryStatus,
  IncidentEventType,
  IncidentSeverity,
  IncidentStatus,
  MonitorStatus,
} from './enums';
import type { MonitorMethod } from './schemas/monitor';

/** ISO-8601 UTC timestamp string. */
export type IsoDate = string;

// ---------- Conventions ----------

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
}

export const PAGINATION = { defaultPage: 1, defaultLimit: 20, maxLimit: 100 } as const;

export interface ApiErrorDetail {
  field: string;
  message: string;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: ApiErrorDetail[];
}

export type MetricsRange = '1h' | '24h' | '7d' | '30d';
export type DashboardRange = '24h' | '7d' | '30d';

// ---------- Health ----------

export interface HealthResponse {
  status: 'ok' | 'error';
  db: 'up' | 'down';
  redis: 'up' | 'down';
}

// ---------- Auth ----------

export interface UserDto {
  id: string;
  name: string;
  email: string;
}

export interface WorkspaceDto {
  id: string;
  name: string;
  slug: string;
  statusPageEnabled?: boolean;
}

export interface AuthResponse {
  user: UserDto;
  workspace: WorkspaceDto;
}

// ---------- Monitors ----------

export interface MonitorDto {
  id: string;
  name: string;
  url: string;
  method: MonitorMethod;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatus: number;
  expectedBodyContains: string | null;
  /** POST only; null for GET and HEAD. */
  requestBody: string | null;
  headers: Record<string, string>;
  alertsEnabled: boolean;
  showOnStatusPage: boolean;
  status: MonitorStatus;
  responseTimeMs: number | null;
  httpStatus: number | null;
  /** Last 24 hours; null when there are no checks. */
  uptimePercentage: number | null;
  lastCheckedAt: IsoDate | null;
  sslExpiresAt: IsoDate | null;
  openIncidentId: string | null;
  createdAt: IsoDate;
  updatedAt: IsoDate;
}

export type MonitorSortField = 'name' | 'status' | 'lastCheckedAt' | 'responseTimeMs' | 'uptime24h';
export type MonitorSort = MonitorSortField | `-${MonitorSortField}`;

export interface MonitorListQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: MonitorStatus;
  sort?: MonitorSort;
}

export interface CheckDiagnostics {
  resolvedIp?: string;
  redirectChain: string[];
  responseHeaders?: Record<string, string>;
  bodySnippet?: string;
}

export interface MonitorCheckDto {
  id: string;
  monitorId: string;
  result: CheckResult;
  httpStatus: number | null;
  responseTimeMs: number;
  errorType: CheckErrorType | null;
  errorMessage: string | null;
  checkedAt: IsoDate;
}

export interface MonitorCheckDetailDto extends MonitorCheckDto {
  diagnostics: CheckDiagnostics | null;
}

export interface MetricsPoint {
  t: IsoDate;
  avgMs: number | null;
  maxMs: number | null;
  failures: number;
}

export interface MonitorMetricsDto {
  range: MetricsRange;
  avgMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  p95Ms: number | null;
  totalChecks: number;
  failedChecks: number;
  uptimePercentage: number | null;
  series: MetricsPoint[];
}

export interface DailyUptime {
  date: string; // YYYY-MM-DD
  uptimePercentage: number | null;
  checks: number;
}

export interface MonitorUptimeDto {
  last24h: number | null;
  last7d: number | null;
  last30d: number | null;
  daily: DailyUptime[];
}

// ---------- Incidents ----------

export interface IncidentListItemDto {
  id: string;
  title: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  cause: string;
  startedAt: IsoDate;
  resolvedAt: IsoDate | null;
  durationSeconds: number | null;
  monitor: { id: string; name: string; url: string };
}

export interface IncidentDetailDto extends IncidentListItemDto {
  checksDuring: MonitorCheckDto[];
}

export interface IncidentEventDto {
  id: string;
  incidentId: string;
  eventType: IncidentEventType;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: IsoDate;
}

// ---------- Dashboard ----------

export interface DashboardOverviewDto {
  totalMonitors: number;
  upMonitors: number;
  downMonitors: number;
  pausedMonitors: number;
  uptimePercentage: number | null;
  openIncidents: number;
  avgResponseTimeMs: number | null;
}

export interface DashboardResponseTimesDto {
  series: { t: IsoDate; avgMs: number | null; p95Ms: number | null }[];
}

export interface LatestCheckDto {
  id: string;
  monitorId: string;
  monitorName: string;
  result: CheckResult;
  httpStatus: number | null;
  responseTimeMs: number;
  checkedAt: IsoDate;
}

// ---------- Alerts ----------

export interface AlertChannelDto {
  id: string;
  type: AlertChannelType;
  name: string;
  destination: string;
  events: AlertEvent[];
  enabled: boolean;
  lastDeliveryStatus: DeliveryStatus | null;
  lastDeliveryAt: IsoDate | null;
  createdAt: IsoDate;
  updatedAt: IsoDate;
}

export interface AlertDeliveryDto {
  id: string;
  channelId: string;
  incidentId: string | null;
  /** The monitor the alert is about; null for test sends. */
  monitorId: string | null;
  event: AlertEvent;
  /** A test send from the alerts page (no incident). */
  isTest: boolean;
  status: DeliveryStatus;
  attempts: number;
  responseCode: number | null;
  error: string | null;
  createdAt: IsoDate;
  deliveredAt: IsoDate | null;
}

// ---------- Public status page ----------

export type OverallStatus = 'OPERATIONAL' | 'DEGRADED' | 'OUTAGE';

export interface PublicIncidentDto {
  title: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  startedAt: IsoDate;
  resolvedAt: IsoDate | null;
  durationSeconds: number | null;
}

export interface PublicStatusDto {
  workspace: { name: string };
  overallStatus: OverallStatus;
  monitors: {
    name: string;
    status: MonitorStatus;
    uptime90d: number | null;
    daily: { date: string; uptimePercentage: number | null }[];
  }[];
  activeIncidents: PublicIncidentDto[];
  recentIncidents: PublicIncidentDto[];
}

/** Ranges accepted by `GET /monitors/:id/metrics` and `GET /dashboard/*` (spec §6.3, §6.5). */
export const METRICS_RANGES = ['1h', '24h', '7d', '30d'] as const satisfies readonly MetricsRange[];
export const DASHBOARD_RANGES = ['24h', '7d', '30d'] as const satisfies readonly DashboardRange[];

/** Chart bucket size per range, in seconds (spec §6.5): 1 min, 15 min, 2 h, 6 h. */
export const METRICS_BUCKET_SECONDS: Record<MetricsRange, number> = {
  '1h': 60,
  '24h': 15 * 60,
  '7d': 2 * 3600,
  '30d': 6 * 3600,
};
