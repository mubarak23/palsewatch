import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  CheckResult,
  IncidentStatus,
  MonitorStatus,
  type DashboardOverviewDto,
  type DashboardRange,
  type DashboardResponseTimesDto,
  type IncidentListItemDto,
  type LatestCheckDto,
} from '@pulsewatch/shared';
import { DataSource, Repository } from 'typeorm';
import { RESPONDED, p95Sql, rangeWindow, uptimeSql } from '../checks/ranges';
import { Incident } from '../database/entities';
import { toIncidentItem } from '../incidents/incident-item';

/** Checks of every monitor in workspace $1, in the window [$2, $3]. */
const WORKSPACE_CHECKS = `
  monitor_checks c
  JOIN monitors m ON m.id = c.monitor_id
  WHERE m.workspace_id = $1 AND c.checked_at >= $2 AND c.checked_at <= $3`;

/**
 * Workspace-wide dashboard numbers (spec §6.5). Ranged numbers use the same epoch-aligned
 * window as the per-monitor metrics, and pool all checks (a monitor checked every 30 s
 * weighs more than one checked hourly).
 */
@Injectable()
export class DashboardService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(Incident) private readonly incidents: Repository<Incident>,
  ) {}

  async overview(
    workspaceId: string,
    range: DashboardRange,
    now = new Date(),
  ): Promise<DashboardOverviewDto> {
    const w = rangeWindow(range, now);
    const [counts] = await this.db.query<
      { total: number; up: number; down: number; paused: number; open_incidents: number }[]
    >(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE status = '${MonitorStatus.UP}')::int AS up,
              count(*) FILTER (WHERE status = '${MonitorStatus.DOWN}')::int AS down,
              count(*) FILTER (WHERE status = '${MonitorStatus.PAUSED}')::int AS paused,
              (SELECT count(*)::int FROM incidents
               WHERE workspace_id = $1 AND status = '${IncidentStatus.OPEN}') AS open_incidents
       FROM monitors WHERE workspace_id = $1`,
      [workspaceId],
    );
    const [stats] = await this.db.query<{ uptime: string | null; avg_ms: number | null }[]>(
      `SELECT ${uptimeSql(`count(*) FILTER (WHERE c.result = '${CheckResult.SUCCESS}')`, 'count(*)')} AS uptime,
              round(avg(c.response_time_ms) FILTER (WHERE c.${RESPONDED}))::int AS avg_ms
       FROM ${WORKSPACE_CHECKS}`,
      [workspaceId, w.from, w.to],
    );
    return {
      totalMonitors: counts!.total,
      upMonitors: counts!.up,
      downMonitors: counts!.down,
      pausedMonitors: counts!.paused,
      uptimePercentage: stats!.uptime === null ? null : Number(stats!.uptime),
      openIncidents: counts!.open_incidents,
      avgResponseTimeMs: stats!.avg_ms,
    };
  }

  /** Avg and p95 per bucket across all monitors; every bucket present, empty ones null. */
  async responseTimes(
    workspaceId: string,
    range: DashboardRange,
    now = new Date(),
  ): Promise<DashboardResponseTimesDto> {
    const w = rangeWindow(range, now);
    const rows = await this.db.query<{ t: Date; avg_ms: number | null; p95_ms: number | null }[]>(
      `WITH agg AS (
         SELECT date_bin($4::interval, c.checked_at, TIMESTAMPTZ 'epoch') AS t,
                round(avg(c.response_time_ms) FILTER (WHERE c.${RESPONDED}))::int AS avg_ms,
                ${p95Sql(`c.${RESPONDED}`)} AS p95_ms
         FROM ${WORKSPACE_CHECKS}
         GROUP BY 1
       )
       SELECT s.t, a.avg_ms, a.p95_ms
       FROM generate_series($2::timestamptz, $5::timestamptz, $4::interval) AS s(t)
       LEFT JOIN agg a ON a.t = s.t
       ORDER BY s.t`,
      [workspaceId, w.from, w.to, w.bucket, w.lastBucket],
    );
    return {
      series: rows.map((r) => ({ t: r.t.toISOString(), avgMs: r.avg_ms, p95Ms: r.p95_ms })),
    };
  }

  /** Most recently started first. */
  async recentIncidents(workspaceId: string, limit: number): Promise<IncidentListItemDto[]> {
    const rows = await this.incidents.find({
      where: { workspaceId },
      relations: { monitor: true },
      order: { startedAt: 'DESC', id: 'DESC' },
      take: limit,
    });
    return rows.map((i) =>
      toIncidentItem(i as Incident & { monitor: NonNullable<Incident['monitor']> }),
    );
  }

  /**
   * Newest checks across the workspace. Takes the newest `limit` per monitor first (an index
   * range scan each), then merges, instead of sorting every check in the workspace.
   */
  async latestChecks(workspaceId: string, limit: number): Promise<LatestCheckDto[]> {
    const rows = await this.db.query<
      {
        id: string;
        monitor_id: string;
        monitor_name: string;
        result: CheckResult;
        http_status: number | null;
        response_time_ms: number;
        checked_at: Date;
      }[]
    >(
      `SELECT c.id, m.id AS monitor_id, m.name AS monitor_name, c.result, c.http_status,
              c.response_time_ms, c.checked_at
       FROM monitors m
       CROSS JOIN LATERAL (
         SELECT * FROM monitor_checks k
         WHERE k.monitor_id = m.id
         ORDER BY k.checked_at DESC, k.id DESC
         LIMIT $2
       ) c
       WHERE m.workspace_id = $1
       ORDER BY c.checked_at DESC, c.id DESC
       LIMIT $2`,
      [workspaceId, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      monitorId: r.monitor_id,
      monitorName: r.monitor_name,
      result: r.result,
      httpStatus: r.http_status,
      responseTimeMs: r.response_time_ms,
      checkedAt: r.checked_at.toISOString(),
    }));
  }
}
