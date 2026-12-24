/**
 * Deterministic mock data for MSW. A seeded PRNG drives 30 days of synthetic checks per
 * monitor; incidents are derived from explicit outage windows using the real 2/2 rule
 * (2 failures open, 2 successes resolve), so the numbers across endpoints agree.
 */
import {
  AlertChannelType,
  AlertEvent,
  CheckErrorType,
  CheckResult,
  DeliveryStatus,
  IncidentEventType,
  IncidentSeverity,
  IncidentStatus,
  MonitorStatus,
  type AlertChannelDto,
  type AlertDeliveryDto,
  type IncidentEventDto,
  type MonitorCheckDetailDto,
  type MonitorDto,
  type MonitorMethod,
  type UserDto,
  type WorkspaceDto,
} from '@pulsewatch/shared';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const DEMO_CREDENTIALS = { email: 'demo@pulsewatch.dev', password: 'Password123' };

// ---------- Records stored by the mock DB ----------

export type MonitorRecord = Omit<
  MonitorDto,
  'responseTimeMs' | 'httpStatus' | 'uptimePercentage' | 'lastCheckedAt' | 'openIncidentId'
>;

export interface IncidentRecord {
  id: string;
  monitorId: string;
  title: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  cause: string;
  startedAt: string;
  resolvedAt: string | null;
  durationSeconds: number | null;
}

export interface UserRecord extends UserDto {
  password: string;
}

export interface MockData {
  now: number;
  users: UserRecord[];
  currentUserId: string | null;
  workspace: WorkspaceDto & { statusPageEnabled: boolean };
  monitors: MonitorRecord[];
  /** Per monitor, newest first. */
  checks: Map<string, MonitorCheckDetailDto[]>;
  incidents: IncidentRecord[];
  incidentEvents: Map<string, IncidentEventDto[]>;
  channels: AlertChannelDto[];
  deliveries: AlertDeliveryDto[];
}

// ---------- Helpers ----------

/** mulberry32: small, fast, deterministic PRNG. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic UUID-shaped ids: stable across resets, unique per prefix + counter. */
export function createIdFactory() {
  let n = 0;
  return (kind: number) => {
    n += 1;
    const tail = n.toString(16).padStart(12, '0');
    return `${kind.toString(16).padStart(8, '0')}-0000-4000-8000-${tail}`;
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

// ---------- Monitor profiles ----------

interface Outage {
  /** Minutes ago the outage starts and (if resolved) ends. */
  startMinAgo: number;
  endMinAgo: number | null;
  errorType: CheckErrorType;
  message: string;
  httpStatus: number | null;
}

interface Profile {
  name: string;
  url: string;
  method: MonitorMethod;
  intervalSeconds: number;
  baseMs: number;
  jitter: number;
  blipRate: number;
  createdMinAgo: number;
  pausedMinAgo?: number;
  /** Just created: the first check has not run yet (status PENDING). */
  neverChecked?: boolean;
  showOnStatusPage?: boolean;
  outages: Outage[];
}

const PROFILES: Profile[] = [
  {
    name: 'Tapnob API Health',
    url: 'https://api.tapnob.io/health',
    method: 'GET',
    intervalSeconds: 60,
    baseMs: 142,
    jitter: 0.25,
    blipRate: 0.001,
    createdMinAgo: 45 * 24 * 60,
    outages: [
      {
        startMinAgo: 5 * 60,
        endMinAgo: 5 * 60 - 15,
        errorType: CheckErrorType.CONNECTION,
        message: 'connect ECONNREFUSED 203.0.113.10:443',
        httpStatus: null,
      },
    ],
  },
  {
    name: 'Payment API',
    url: 'https://payments.example.com/v1/health',
    method: 'GET',
    intervalSeconds: 60,
    baseMs: 238,
    jitter: 0.3,
    blipRate: 0.002,
    createdMinAgo: 40 * 24 * 60,
    outages: [
      {
        startMinAgo: 25,
        endMinAgo: null,
        errorType: CheckErrorType.UNEXPECTED_STATUS,
        message: 'Expected 200, got 503',
        httpStatus: 503,
      },
    ],
  },
  {
    name: 'Auth Service',
    url: 'https://auth.example.com/healthz',
    method: 'GET',
    intervalSeconds: 30,
    baseMs: 88,
    jitter: 0.2,
    blipRate: 0,
    createdMinAgo: 60 * 24 * 60,
    outages: [],
  },
  {
    name: 'Marketing Site',
    url: 'https://www.example.com',
    method: 'HEAD',
    intervalSeconds: 300,
    baseMs: 320,
    jitter: 0.35,
    blipRate: 0.003,
    createdMinAgo: 90 * 24 * 60,
    outages: [],
  },
  {
    name: 'Search API',
    url: 'https://search.example.com/status',
    method: 'GET',
    intervalSeconds: 60,
    baseMs: 205,
    jitter: 0.3,
    blipRate: 0.001,
    createdMinAgo: 50 * 24 * 60,
    outages: [
      {
        startMinAgo: 2 * 24 * 60,
        endMinAgo: 2 * 24 * 60 - 180,
        errorType: CheckErrorType.UNEXPECTED_STATUS,
        message: 'Expected 200, got 502',
        httpStatus: 502,
      },
    ],
  },
  {
    name: 'Billing API',
    url: 'https://billing.example.com/health',
    method: 'GET',
    intervalSeconds: 600,
    baseMs: 455,
    jitter: 0.4,
    blipRate: 0.002,
    createdMinAgo: 35 * 24 * 60,
    outages: [
      {
        startMinAgo: 6 * 24 * 60,
        endMinAgo: 6 * 24 * 60 - 120,
        errorType: CheckErrorType.TIMEOUT,
        message: 'Request timed out after 10000 ms',
        httpStatus: null,
      },
    ],
  },
  {
    name: 'Webhooks Relay',
    url: 'https://hooks.example.com/ping',
    method: 'GET',
    intervalSeconds: 300,
    baseMs: 120,
    jitter: 0.2,
    blipRate: 0.001,
    createdMinAgo: 20 * 24 * 60,
    pausedMinAgo: 3 * 24 * 60,
    outages: [],
  },
  {
    name: 'Status Page CDN',
    url: 'https://cdn.example.com/status.json',
    method: 'GET',
    intervalSeconds: 60,
    baseMs: 60,
    jitter: 0.2,
    blipRate: 0,
    createdMinAgo: 2,
    neverChecked: true,
    showOnStatusPage: false,
    outages: [],
  },
];

// ---------- Check generation ----------

const FINE_WINDOW = DAY; // last 24h: a check every 5 minutes
const FINE_STEP = 5 * MINUTE;
const COARSE_STEP = HOUR; // older history: hourly
const HISTORY = 30 * DAY;

function checkTimes(start: number, end: number): number[] {
  const times: number[] = [];
  const now = end;
  // Align to the grid so all monitors share bucket boundaries.
  let t = Math.ceil(start / FINE_STEP) * FINE_STEP;
  while (t <= now) {
    times.push(t);
    t += now - t <= FINE_WINDOW ? FINE_STEP : COARSE_STEP;
  }
  return times;
}

function failureDiagnostics(outage: Pick<Outage, 'errorType' | 'httpStatus'>) {
  return {
    resolvedIp: '203.0.113.10',
    redirectChain: [] as string[],
    responseHeaders:
      outage.httpStatus !== null
        ? { 'content-type': 'text/html', server: 'nginx', 'retry-after': '30' }
        : undefined,
    bodySnippet:
      outage.httpStatus !== null
        ? `<html><head><title>${outage.httpStatus} Service Unavailable</title></head><body>upstream unavailable</body></html>`
        : undefined,
  };
}

// ---------- Build ----------

export function buildMockData(now = Math.floor(Date.now() / MINUTE) * MINUTE): MockData {
  const id = createIdFactory();
  const userId = id(1);
  const users: UserRecord[] = [
    {
      id: userId,
      name: 'Demo User',
      email: DEMO_CREDENTIALS.email,
      password: DEMO_CREDENTIALS.password,
    },
  ];
  const workspace = {
    id: id(2),
    name: "Demo User's Workspace",
    slug: 'demo-a1b2',
    statusPageEnabled: true,
  };

  const monitors: MonitorRecord[] = [];
  const checks = new Map<string, MonitorCheckDetailDto[]>();
  const incidents: IncidentRecord[] = [];
  const incidentEvents = new Map<string, IncidentEventDto[]>();

  const emailChannelId = id(5);
  const webhookChannelId = id(5);

  PROFILES.forEach((p, index) => {
    const rng = createRng(1000 + index * 7919);
    const monitorId = id(3);
    const createdAt = now - p.createdMinAgo * MINUTE;
    const pausedAt = p.pausedMinAgo !== undefined ? now - p.pausedMinAgo * MINUTE : null;

    monitors.push({
      id: monitorId,
      name: p.name,
      url: p.url,
      method: p.method,
      intervalSeconds: p.intervalSeconds,
      timeoutMs: 10_000,
      expectedStatus: 200,
      expectedBodyContains: null,
      requestBody: null,
      headers: {},
      alertsEnabled: true,
      showOnStatusPage: p.showOnStatusPage ?? true,
      status: MonitorStatus.PENDING, // derived below
      sslExpiresAt: p.url.startsWith('https') ? iso(now + (40 + index * 11) * DAY) : null,
      createdAt: iso(createdAt),
      updatedAt: iso(createdAt),
    });

    const start = Math.max(createdAt + MINUTE, now - HISTORY);
    const end = p.neverChecked ? start : (pausedAt ?? now);
    const list: MonitorCheckDetailDto[] = [];
    let prevFailed = false;

    for (const t of start < end ? checkTimes(start, end) : []) {
      const outage = p.outages.find(
        (o) =>
          t >= now - o.startMinAgo * MINUTE &&
          (o.endMinAgo === null || t < now - o.endMinAgo * MINUTE),
      );
      const blip = !outage && !prevFailed && rng() < p.blipRate;
      const hourOfDay = new Date(t).getUTCHours();
      const diurnal = 1 + 0.15 * Math.sin(((hourOfDay - 6) / 24) * 2 * Math.PI);
      const spike = rng() < 0.01 ? 2 + rng() * 2 : 1;
      const latency = Math.round(p.baseMs * diurnal * spike * (1 + (rng() - 0.5) * 2 * p.jitter));

      if (outage || blip) {
        const failure = outage ?? {
          errorType: CheckErrorType.TIMEOUT,
          message: 'Request timed out after 10000 ms',
          httpStatus: null,
        };
        const timedOut = failure.errorType === CheckErrorType.TIMEOUT;
        list.push({
          id: id(4),
          monitorId,
          result: CheckResult.FAILURE,
          httpStatus: failure.httpStatus,
          responseTimeMs: timedOut ? 10_000 : Math.round(latency * 0.6),
          errorType: failure.errorType,
          errorMessage: failure.message,
          checkedAt: iso(t),
          diagnostics: failureDiagnostics(failure),
        });
        prevFailed = true;
      } else {
        list.push({
          id: id(4),
          monitorId,
          result: CheckResult.SUCCESS,
          httpStatus: 200,
          responseTimeMs: Math.max(5, latency),
          errorType: null,
          errorMessage: null,
          checkedAt: iso(t),
          diagnostics: null,
        });
        prevFailed = false;
      }
    }

    // Incidents from outage windows, applying the 2-failure / 2-success rule to the checks.
    const ascending = list;
    for (const outage of p.outages) {
      const oStart = now - outage.startMinAgo * MINUTE;
      const firstFail = ascending.findIndex(
        (c) => c.result === CheckResult.FAILURE && Date.parse(c.checkedAt) >= oStart,
      );
      const secondFail = ascending[firstFail + 1];
      const first = ascending[firstFail];
      if (!first || secondFail?.result !== CheckResult.FAILURE) continue;

      let firstSuccessIdx = -1;
      for (let i = firstFail + 1; i < ascending.length; i++) {
        if (ascending[i]?.result === CheckResult.SUCCESS) {
          firstSuccessIdx = i;
          break;
        }
      }
      const recovered = firstSuccessIdx >= 0 ? ascending[firstSuccessIdx] : undefined;
      const resolvedCheck =
        firstSuccessIdx >= 0 && ascending[firstSuccessIdx + 1]?.result === CheckResult.SUCCESS
          ? ascending[firstSuccessIdx + 1]
          : undefined;

      const startedAt = Date.parse(first.checkedAt);
      const openedAt = Date.parse(secondFail.checkedAt);
      const resolvedAt = resolvedCheck ? Date.parse(resolvedCheck.checkedAt) : null;
      const durationSeconds =
        resolvedAt !== null ? Math.round((resolvedAt - startedAt) / 1000) : null;
      const downFor = (resolvedAt ?? now) - startedAt;

      const incidentId = id(6);
      incidents.push({
        id: incidentId,
        monitorId,
        title: `${p.name} is down`,
        status: resolvedAt !== null ? IncidentStatus.RESOLVED : IncidentStatus.OPEN,
        severity: downFor > 15 * MINUTE ? IncidentSeverity.MAJOR : IncidentSeverity.MINOR,
        cause: outage.message,
        startedAt: iso(startedAt),
        resolvedAt: resolvedAt !== null ? iso(resolvedAt) : null,
        durationSeconds,
      });

      const webhookFailed = outage.errorType === CheckErrorType.TIMEOUT;
      const ev = (type: IncidentEventType, at: number, message: string) => ({
        id: id(7),
        incidentId,
        eventType: type,
        message,
        metadata: null,
        createdAt: iso(at),
      });
      const events: IncidentEventDto[] = [
        ev(IncidentEventType.CHECK_FAILED, startedAt, `Check failed: ${outage.message}`),
        ev(
          IncidentEventType.FAILURE_CONFIRMED,
          openedAt,
          'Failure confirmed by 2 consecutive failed checks',
        ),
        ev(IncidentEventType.INCIDENT_OPENED, openedAt + 1000, `${p.name} is down`),
        ev(IncidentEventType.ALERT_DISPATCHED, openedAt + 5000, 'Email sent to ops@example.com'),
        webhookFailed
          ? ev(
              IncidentEventType.ALERT_FAILED,
              openedAt + 31 * MINUTE,
              'Webhook "Slack #alerts" failed after 5 attempts: Request timed out after 5000 ms',
            )
          : ev(
              IncidentEventType.ALERT_DISPATCHED,
              openedAt + 6000,
              'Webhook "Slack #alerts" delivered (200)',
            ),
      ];
      if (recovered) {
        events.push(
          ev(
            IncidentEventType.SERVICE_RECOVERED,
            Date.parse(recovered.checkedAt),
            `Check succeeded (${recovered.httpStatus}, ${recovered.responseTimeMs} ms)`,
          ),
        );
      }
      if (resolvedAt !== null) {
        events.push(
          ev(
            IncidentEventType.INCIDENT_RESOLVED,
            resolvedAt,
            'Resolved after 2 consecutive successful checks',
          ),
        );
      }
      incidentEvents.set(incidentId, events);
    }

    checks.set(monitorId, [...list].reverse()); // store newest first
  });

  // Monitor status derived from checks + incidents.
  for (const m of monitors) {
    const latest = checks.get(m.id)?.[0];
    const open = incidents.some((i) => i.monitorId === m.id && i.status === IncidentStatus.OPEN);
    const profile = PROFILES[monitors.indexOf(m)];
    m.status =
      profile?.pausedMinAgo !== undefined
        ? MonitorStatus.PAUSED
        : !latest
          ? MonitorStatus.PENDING
          : open
            ? MonitorStatus.DOWN
            : MonitorStatus.UP;
  }

  // Alert channels + deliveries for every incident transition.
  const deliveries: AlertDeliveryDto[] = [];
  for (const inc of incidents) {
    const events = incidentEvents.get(inc.id) ?? [];
    const opened = events.find((e) => e.eventType === IncidentEventType.INCIDENT_OPENED);
    const failed = events.some((e) => e.eventType === IncidentEventType.ALERT_FAILED);
    if (opened) {
      const at = Date.parse(opened.createdAt);
      deliveries.push({
        id: id(8),
        channelId: emailChannelId,
        incidentId: inc.id,
        monitorId: inc.monitorId,
        event: AlertEvent.MONITOR_DOWN,
        isTest: false,
        status: DeliveryStatus.SENT,
        attempts: 1,
        responseCode: null,
        error: null,
        createdAt: iso(at + 4000),
        deliveredAt: iso(at + 5000),
      });
      deliveries.push({
        id: id(8),
        channelId: webhookChannelId,
        incidentId: inc.id,
        monitorId: inc.monitorId,
        event: AlertEvent.MONITOR_DOWN,
        isTest: false,
        status: failed ? DeliveryStatus.FAILED : DeliveryStatus.SENT,
        attempts: failed ? 5 : 1,
        responseCode: failed ? null : 200,
        error: failed ? 'Request timed out after 5000 ms' : null,
        createdAt: iso(at + 4000),
        deliveredAt: failed ? null : iso(at + 6000),
      });
    }
    if (inc.resolvedAt) {
      const at = Date.parse(inc.resolvedAt);
      for (const channelId of [emailChannelId, webhookChannelId]) {
        deliveries.push({
          id: id(8),
          channelId,
          incidentId: inc.id,
          monitorId: inc.monitorId,
          event: AlertEvent.MONITOR_RECOVERED,
          isTest: false,
          status: DeliveryStatus.SENT,
          attempts: 1,
          responseCode: channelId === webhookChannelId ? 200 : null,
          error: null,
          createdAt: iso(at + 4000),
          deliveredAt: iso(at + 5000),
        });
      }
    }
  }
  deliveries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const lastFor = (channelId: string) => deliveries.find((d) => d.channelId === channelId);
  const channelBase = iso(now - 30 * DAY);
  const channels: AlertChannelDto[] = [
    {
      id: emailChannelId,
      type: AlertChannelType.EMAIL,
      name: 'On-call email',
      destination: 'ops@example.com',
      events: Object.values(AlertEvent),
      enabled: true,
      lastDeliveryStatus: lastFor(emailChannelId)?.status ?? null,
      lastDeliveryAt: lastFor(emailChannelId)?.createdAt ?? null,
      createdAt: channelBase,
      updatedAt: channelBase,
    },
    {
      id: webhookChannelId,
      type: AlertChannelType.WEBHOOK,
      name: 'Slack #alerts',
      destination: 'https://hooks.slack.example.com/services/T000/B000/XXXXXXXX',
      events: [AlertEvent.MONITOR_DOWN, AlertEvent.MONITOR_RECOVERED],
      enabled: true,
      lastDeliveryStatus: lastFor(webhookChannelId)?.status ?? null,
      lastDeliveryAt: lastFor(webhookChannelId)?.createdAt ?? null,
      createdAt: channelBase,
      updatedAt: channelBase,
    },
  ];

  return {
    now,
    users,
    currentUserId: userId,
    workspace,
    monitors,
    checks,
    incidents: incidents.sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    incidentEvents,
    channels,
    deliveries,
  };
}
