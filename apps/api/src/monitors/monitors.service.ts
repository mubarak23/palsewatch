import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  MONITOR_LIMITS,
  type MonitorDto,
  type MonitorMethod,
  MonitorStatus,
  type Paginated,
} from '@pulsewatch/shared';
import { DataSource, Repository } from 'typeorm';
import { offsetOf, paginated } from '../common/dto/pagination.dto';
import { Monitor } from '../database/entities';
import { BlockedTargetError, TargetResolutionError } from '../monitoring/safe-http/guard';
import { TargetGuardService } from '../monitoring/safe-http/target-guard.service';
import type { CreateMonitorDto, ListMonitorsQueryDto, UpdateMonitorDto } from './dto/monitor.dto';

export const BLOCKED_TARGET_MESSAGE = 'This URL points to a private or disallowed address.';
export const UNRESOLVABLE_HOST_MESSAGE = 'Could not resolve the URL hostname';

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
 * Scheduling (create/update/delete/pause/resume) is wired in Phase 3.
 */
@Injectable()
export class MonitorsService {
  private readonly logger = new Logger(MonitorsService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    private readonly targetGuard: TargetGuardService,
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
    const monitor = await this.monitors.save(
      this.monitors.create({
        workspaceId,
        name: dto.name,
        url: dto.url,
        method: dto.method ?? 'GET',
        intervalSeconds: dto.intervalSeconds ?? MONITOR_LIMITS.defaultIntervalSeconds,
        timeoutMs: dto.timeoutMs ?? MONITOR_LIMITS.defaultTimeoutMs,
        expectedStatus: dto.expectedStatus ?? MONITOR_LIMITS.defaultExpectedStatus,
        expectedBodyContains: dto.expectedBodyContains || null,
        headers: dto.headers ?? {},
        alertsEnabled: dto.alertsEnabled ?? true,
        showOnStatusPage: dto.showOnStatusPage ?? true,
        status: MonitorStatus.PENDING,
      }),
    );
    // TODO(Phase 3): upsert the BullMQ scheduler and enqueue an immediate first check.
    return this.get(workspaceId, monitor.id);
  }

  async update(workspaceId: string, id: string, dto: UpdateMonitorDto): Promise<MonitorDto> {
    const monitor = await this.findEntity(workspaceId, id);
    if (dto.url !== undefined && dto.url !== monitor.url) await this.assertTargetAllowed(dto.url);

    const { expectedBodyContains, ...rest } = dto;
    Object.assign(monitor, rest);
    if (expectedBodyContains !== undefined) {
      monitor.expectedBodyContains = expectedBodyContains || null;
    }
    await this.monitors.save(monitor);
    // TODO(Phase 3): upsert the scheduler when intervalSeconds or url changed.
    return this.get(workspaceId, id);
  }

  async remove(workspaceId: string, id: string): Promise<void> {
    // TODO(Phase 3): remove the scheduler before deleting the row.
    const { affected } = await this.monitors.delete({ id, workspaceId });
    if (!affected) throw new NotFoundException('Monitor not found');
  }

  /** DB-only until Phase 3 (which also removes the scheduler). */
  async pause(workspaceId: string, id: string): Promise<MonitorDto> {
    const monitor = await this.findEntity(workspaceId, id);
    await this.monitors.update(monitor.id, {
      status: MonitorStatus.PAUSED,
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
    });
    return this.get(workspaceId, id);
  }

  /** DB-only until Phase 3 (which also upserts the scheduler and enqueues a check). */
  async resume(workspaceId: string, id: string): Promise<MonitorDto> {
    const monitor = await this.findEntity(workspaceId, id);
    if (monitor.status === MonitorStatus.PAUSED) {
      await this.monitors.update(monitor.id, { status: MonitorStatus.PENDING });
    }
    return this.get(workspaceId, id);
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
