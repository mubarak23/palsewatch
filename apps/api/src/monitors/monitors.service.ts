import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  MONITOR_LIMITS,
  type MonitorDto,
  type MonitorMethod,
  MonitorStatus,
  methodHasBody,
  type Paginated,
  SseEvent,
} from '@pulsewatch/shared';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { DataSource, Repository } from 'typeorm';
import { offsetOf, paginated } from '../common/dto/pagination.dto';
import { withTimeout } from '../common/utils/with-timeout';
import { Monitor } from '../database/entities';
import { resolveOnPause } from '../monitoring/incident-engine.service';
import { BlockedTargetError, TargetResolutionError } from '../monitoring/safe-http/guard';
import { TargetGuardService } from '../monitoring/safe-http/target-guard.service';
import { MAINTENANCE_QUEUE, SSL_SCAN_JOB, type SslScanJobData } from '../queues/queues.constants';
import { EventPublisher } from '../realtime/event-publisher.service';
import { REDIS } from '../redis/redis.module';
import type { CreateMonitorDto, ListMonitorsQueryDto, UpdateMonitorDto } from './dto/monitor.dto';
import { MonitorSchedulerService } from './monitor-scheduler.service';

export const BLOCKED_TARGET_MESSAGE = 'This URL points to a private or disallowed address.';
export const UNRESOLVABLE_HOST_MESSAGE = 'Could not resolve the URL hostname';
export const CHECK_NOW_LIMIT = 5; // per monitor per minute (spec §6.1)
const SCHEDULER_TIMEOUT_MS = 2000;

/** Row shape of MONITOR_SELECT. */
interface MonitorRow {
  id: string;
  name: string;
  url: string;
  method: MonitorMethod;
  interval_seconds: number;
  timeout_ms: number;
  expected_status: number;
  expected_body_contains: string | null;
  request_body: string | null;
  headers: Record<string, string>;
  alerts_enabled: boolean;
  show_on_status_page: boolean;
  status: MonitorStatus;
  last_checked_at: Date | null;
  last_response_time_ms: number | null;
  last_http_status: number | null;
  ssl_expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
  uptime: string | null;
  open_incident_id: string | null;
}

/**
 * Monitor plus `uptimePercentage` over the last 24 hours (null without checks; uses the
 * (monitor_id, checked_at DESC) index) and the id of its open incident, if any.
 */
const MONITOR_SELECT = `
  SELECT m.*, u.uptime, oi.id AS open_incident_id
  FROM monitors m
  LEFT JOIN LATERAL (
    SELECT CASE WHEN count(*) = 0 THEN NULL
           ELSE round(100.0 * count(*) FILTER (WHERE c.result = 'SUCCESS') / count(*), 2)
           END AS uptime
    FROM monitor_checks c
    WHERE c.monitor_id = m.id AND c.checked_at >= now() - interval '24 hours'
  ) u ON true
  LEFT JOIN incidents oi ON oi.monitor_id = m.id AND oi.status = 'OPEN'`;

/** Sort expressions (whitelisted; never interpolate user input). Nulls always sort last. */
const SORT_SQL: Record<string, string> = {
  name: 'lower(m.name)',
  // Most urgent first when ascending, matching the web app.
  status: `array_position(ARRAY['DOWN','PENDING','UP','PAUSED']::monitor_status[], m.status)`,
  lastCheckedAt: 'm.last_checked_at',
  responseTimeMs: 'm.last_response_time_ms',
  uptime24h: 'u.uptime',
};

const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

function toDto(r: MonitorRow): MonitorDto {
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    method: r.method,
    intervalSeconds: r.interval_seconds,
    timeoutMs: r.timeout_ms,
    expectedStatus: r.expected_status,
    expectedBodyContains: r.expected_body_contains,
    requestBody: r.request_body,
    headers: r.headers,
    alertsEnabled: r.alerts_enabled,
    showOnStatusPage: r.show_on_status_page,
    status: r.status,
    responseTimeMs: r.last_response_time_ms,
    httpStatus: r.last_http_status,
    uptimePercentage: r.uptime === null ? null : Number(r.uptime),
    lastCheckedAt: r.last_checked_at?.toISOString() ?? null,
    sslExpiresAt: r.ssl_expires_at?.toISOString() ?? null,
    openIncidentId: r.open_incident_id,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

/**
 * Monitor CRUD. Every query is scoped by workspaceId; another workspace's monitor is a 404.
 *
 * Scheduler calls (Redis) are best effort: Postgres is the source of truth, a failure is
 * logged, and the worker's reconcile job (boot + every 10 min) repairs any drift. The
 * processor also skips paused/deleted monitors and drops their schedulers.
 */
@Injectable()
export class MonitorsService {
  private readonly logger = new Logger(MonitorsService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    private readonly targetGuard: TargetGuardService,
    private readonly scheduler: MonitorSchedulerService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly events: EventPublisher,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly maintenance: Queue<SslScanJobData>,
  ) {}

  async list(workspaceId: string, q: ListMonitorsQueryDto): Promise<Paginated<MonitorDto>> {
    const params: unknown[] = [workspaceId];
    const where = ['m.workspace_id = $1'];
    if (q.search) {
      params.push(`%${escapeLike(q.search)}%`);
      where.push(`(m.name ILIKE $${params.length} OR m.url ILIKE $${params.length})`);
    }
    if (q.status) {
      params.push(q.status);
      where.push(`m.status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');

    const sort = q.sort ?? 'name';
    const desc = sort.startsWith('-');
    const sortExpr = SORT_SQL[desc ? sort.slice(1) : sort] ?? SORT_SQL.name;

    const [rows, countRows] = await Promise.all([
      this.dataSource.query<MonitorRow[]>(
        `${MONITOR_SELECT}
         WHERE ${whereSql}
         ORDER BY ${sortExpr} ${desc ? 'DESC' : 'ASC'} NULLS LAST, lower(m.name) ASC, m.id ASC
         LIMIT ${q.limit} OFFSET ${offsetOf(q.page, q.limit)}`,
        params,
      ),
      this.dataSource.query<{ total: number }[]>(
        `SELECT count(*)::int AS total FROM monitors m WHERE ${whereSql}`,
        params,
      ),
    ]);
    return paginated(rows.map(toDto), countRows[0]?.total ?? 0, q.page, q.limit);
  }

  async get(workspaceId: string, id: string): Promise<MonitorDto> {
    const [row] = await this.dataSource.query<MonitorRow[]>(
      `${MONITOR_SELECT} WHERE m.id = $1 AND m.workspace_id = $2`,
      [id, workspaceId],
    );
    if (!row) throw new NotFoundException('Monitor not found');
    return toDto(row);
  }

  async create(workspaceId: string, dto: CreateMonitorDto): Promise<MonitorDto> {
    await this.assertTargetAllowed(dto.url);
    const method = dto.method ?? 'GET';
    const monitor = await this.monitors.save(
      this.monitors.create({
        workspaceId,
        name: dto.name,
        url: dto.url,
        method,
        intervalSeconds: dto.intervalSeconds ?? MONITOR_LIMITS.defaultIntervalSeconds,
        timeoutMs: dto.timeoutMs ?? MONITOR_LIMITS.defaultTimeoutMs,
        expectedStatus: dto.expectedStatus ?? MONITOR_LIMITS.defaultExpectedStatus,
        expectedBodyContains: dto.expectedBodyContains || null,
        requestBody: methodHasBody(method) ? dto.requestBody || null : null,
        headers: dto.headers ?? {},
        alertsEnabled: dto.alertsEnabled ?? true,
        showOnStatusPage: dto.showOnStatusPage ?? true,
        status: MonitorStatus.PENDING,
      }),
    );
    // The scheduler's first run is immediate, which is the "first check" (spec §6.3).
    await this.schedule('upsert', monitor.id, () => this.scheduler.upsert(monitor));
    await this.queueSslScan(monitor);
    return this.get(workspaceId, monitor.id);
  }

  async update(workspaceId: string, id: string, dto: UpdateMonitorDto): Promise<MonitorDto> {
    const monitor = await this.findEntity(workspaceId, id);
    if (dto.url !== undefined && dto.url !== monitor.url) await this.assertTargetAllowed(dto.url);

    const urlChanged = dto.url !== undefined && dto.url !== monitor.url;
    const reschedule =
      (dto.intervalSeconds !== undefined && dto.intervalSeconds !== monitor.intervalSeconds) ||
      urlChanged;

    const { expectedBodyContains, requestBody, ...rest } = dto;
    Object.assign(monitor, rest);
    if (expectedBodyContains !== undefined) {
      monitor.expectedBodyContains = expectedBodyContains || null;
    }
    if (requestBody !== undefined) monitor.requestBody = requestBody || null;
    // Only POST sends a body: switching to GET or HEAD drops it.
    if (!methodHasBody(monitor.method)) monitor.requestBody = null;
    // The old certificate belongs to the old URL; the new one is read right after saving.
    if (urlChanged) {
      monitor.sslExpiresAt = null;
      monitor.sslAlertedThreshold = null;
    }
    await this.monitors.save(monitor);
    // New interval or URL: re-upsert, which also runs a check right away.
    if (reschedule && monitor.status !== MonitorStatus.PAUSED) {
      await this.schedule('upsert', id, () => this.scheduler.upsert(monitor));
    }
    if (urlChanged && monitor.status !== MonitorStatus.PAUSED) await this.queueSslScan(monitor);
    return this.get(workspaceId, id);
  }

  async remove(workspaceId: string, id: string): Promise<void> {
    const monitor = await this.findEntity(workspaceId, id);
    await this.schedule('remove', id, () => this.scheduler.remove(id));
    await this.monitors.delete({ id: monitor.id, workspaceId });
  }

  async pause(workspaceId: string, id: string): Promise<MonitorDto> {
    const monitor = await this.findEntity(workspaceId, id);
    // The UPDATE locks the row, so an in-flight check either commits first (and its incident
    // is resolved here) or sees PAUSED and discards its result.
    const now = new Date();
    const resolved = await this.monitors.manager.transaction(async (tx) => {
      await tx.getRepository(Monitor).update(monitor.id, {
        status: MonitorStatus.PAUSED,
        consecutiveFailures: 0,
        consecutiveSuccesses: 0,
        firstFailureAt: null,
      });
      return resolveOnPause(tx, monitor.id, now);
    });
    await this.schedule('remove', id, () => this.scheduler.remove(id));
    if (monitor.status !== MonitorStatus.PAUSED) {
      await this.events.publish(workspaceId, SseEvent.MONITOR_STATUS_CHANGED, {
        monitorId: id,
        from: monitor.status,
        to: MonitorStatus.PAUSED,
      });
    }
    if (resolved) {
      await this.events.publish(workspaceId, SseEvent.INCIDENT_RESOLVED, {
        incidentId: resolved.id,
        monitorId: id,
        durationSeconds: resolved.durationSeconds,
      });
    }
    return this.get(workspaceId, id);
  }

  /** PAUSED → PENDING and re-scheduled (first check runs immediately). Otherwise a no-op. */
  async resume(workspaceId: string, id: string): Promise<MonitorDto> {
    const monitor = await this.findEntity(workspaceId, id);
    if (monitor.status === MonitorStatus.PAUSED) {
      await this.monitors.update(monitor.id, { status: MonitorStatus.PENDING });
      await this.schedule('upsert', id, () => this.scheduler.upsert(monitor));
      await this.events.publish(workspaceId, SseEvent.MONITOR_STATUS_CHANGED, {
        monitorId: id,
        from: MonitorStatus.PAUSED,
        to: MonitorStatus.PENDING,
      });
    }
    return this.get(workspaceId, id);
  }

  /**
   * One-off check (202). Limited to CHECK_NOW_LIMIT per monitor per minute, counted in Redis
   * so the limit holds across API instances. Unlike scheduling, failures here are reported.
   */
  async checkNow(workspaceId: string, id: string): Promise<{ queued: true }> {
    const monitor = await this.findEntity(workspaceId, id);
    if (monitor.status === MonitorStatus.PAUSED) {
      throw new ConflictException('Resume the monitor to run a check');
    }
    try {
      const key = `rl:check-now:${id}:${Math.floor(Date.now() / 60_000)}`;
      const count = await withTimeout(
        this.redis.multi().incr(key).expire(key, 60).exec(),
        SCHEDULER_TIMEOUT_MS,
        'check-now rate limit',
      );
      if (Number(count?.[0]?.[1] ?? 0) > CHECK_NOW_LIMIT) {
        throw new HttpException(
          'Too many manual checks for this monitor, try again in a minute',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await withTimeout(this.scheduler.runNow(id), SCHEDULER_TIMEOUT_MS, 'check-now enqueue');
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.logger.error({ monitorId: id, err }, 'Could not queue a manual check');
      throw new ServiceUnavailableException('Could not queue the check, try again shortly');
    }
    return { queued: true };
  }

  private async schedule(action: string, monitorId: string, op: () => Promise<void>) {
    try {
      await withTimeout(op(), SCHEDULER_TIMEOUT_MS, `scheduler ${action}`);
    } catch (err) {
      this.logger.warn(
        { monitorId, err },
        `Scheduler ${action} failed; the reconcile job will repair it`,
      );
    }
  }

  /**
   * Reads an https monitor's certificate now instead of at the next 6-hourly scan. Best
   * effort: if Redis is unavailable, the scheduled scan picks it up.
   */
  private async queueSslScan(monitor: Pick<Monitor, 'id' | 'url'>): Promise<void> {
    if (!monitor.url.toLowerCase().startsWith('https://')) return;
    try {
      await withTimeout(
        this.maintenance.add(
          SSL_SCAN_JOB,
          { monitorId: monitor.id },
          { removeOnComplete: 100, removeOnFail: 100 },
        ),
        SCHEDULER_TIMEOUT_MS,
        'ssl-scan enqueue',
      );
    } catch (err) {
      this.logger.warn({ monitorId: monitor.id, err }, 'Could not queue an SSL scan');
    }
  }

  private async findEntity(workspaceId: string, id: string): Promise<Monitor> {
    const monitor = await this.monitors.findOneBy({ id, workspaceId });
    if (!monitor) throw new NotFoundException('Monitor not found');
    return monitor;
  }

  /** SSRF pre-check (spec §6.3): 422 for blocked targets, 400 for unresolvable hosts. */
  private async assertTargetAllowed(url: string): Promise<void> {
    try {
      await this.targetGuard.check(url);
    } catch (err) {
      if (err instanceof BlockedTargetError) {
        this.logger.warn({ url, reason: err.reason }, 'Blocked monitor target');
        throw new UnprocessableEntityException({
          message: BLOCKED_TARGET_MESSAGE,
          details: [{ field: 'url', message: BLOCKED_TARGET_MESSAGE }],
        });
      }
      if (err instanceof TargetResolutionError) {
        throw new BadRequestException({
          message: 'Validation failed',
          details: [{ field: 'url', message: UNRESOLVABLE_HOST_MESSAGE }],
        });
      }
      throw err;
    }
  }
}
