import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  CheckResult,
  IncidentStatus,
  MonitorStatus,
  type IncidentSeverity,
  type OverallStatus,
  type PublicIncidentDto,
  type PublicStatusDto,
} from '@pulsewatch/shared';
import { DataSource } from 'typeorm';
import { uptimeSql } from '../checks/ranges';
import { StatusPageCache } from './status-page-cache';

const DAY_MS = 86_400_000;
export const STATUS_UPTIME_DAYS = 90;
export const RECENT_INCIDENT_DAYS = 14;
const RECENT_INCIDENT_LIMIT = 50;

/** What a slug can look like (lowercase letters, digits, single hyphens; at most 60 chars). */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isValidSlug = (slug: string) => slug.length <= 60 && SLUG_RE.test(slug);

/**
 * Overall banner (spec §6.8), from monitors that are not paused: every one DOWN is an
 * OUTAGE, some DOWN is DEGRADED, otherwise (including no monitors) OPERATIONAL.
 */
export function overallStatus(statuses: MonitorStatus[]): OverallStatus {
  const active = statuses.filter((s) => s !== MonitorStatus.PAUSED);
  const down = active.filter((s) => s === MonitorStatus.DOWN).length;
  if (down === 0) return 'OPERATIONAL';
  return down === active.length ? 'OUTAGE' : 'DEGRADED';
}

interface IncidentRow {
  title: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  started_at: Date;
  resolved_at: Date | null;
  duration_seconds: number | null;
}

/** Only these fields ever leave the API: no ids, URLs, headers or causes. */
const toPublicIncident = (r: IncidentRow): PublicIncidentDto => ({
  title: r.title,
  status: r.status,
  severity: r.severity,
  startedAt: r.started_at.toISOString(),
  resolvedAt: r.resolved_at?.toISOString() ?? null,
  durationSeconds: r.duration_seconds,
});

const num = (v: string | null): number | null => (v === null ? null : Number(v));
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The public status page (spec §6.8). Monitors hidden from the status page, and their
 * incidents, never appear. Responses (including "not found") are cached for 30 s.
 */
@Injectable()
export class PublicStatusService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly cache: StatusPageCache,
  ) {}

  /** The page for `slug`, or null when the slug is unknown or its status page is off. */
  async get(slug: string): Promise<PublicStatusDto | null> {
    if (!isValidSlug(slug)) return null;
    const cached = await this.cache.get(slug);
    if (cached.hit) return cached.body;
    const body = await this.build(slug);
    await this.cache.set(slug, body);
    return body;
  }

  async build(slug: string, now = new Date()): Promise<PublicStatusDto | null> {
    const [workspace] = await this.db.query<{ id: string; name: string }[]>(
      `SELECT id, name FROM workspaces WHERE slug = $1 AND status_page_enabled`,
      [slug],
    );
    if (!workspace) return null;

    const monitors = await this.db.query<{ id: string; name: string; status: MonitorStatus }[]>(
      `SELECT id, name, status FROM monitors
       WHERE workspace_id = $1 AND show_on_status_page
       ORDER BY created_at, id`,
      [workspace.id],
    );
    const ids = monitors.map((m) => m.id);

    // 90 UTC days ending today (today is partial), the same days as GET /monitors/:id/uptime.
    const today = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
    const firstDay = today - (STATUS_UPTIME_DAYS - 1) * DAY_MS;

    const daily = ids.length
      ? await this.db.query<{ monitor_id: string; date: string; uptime: string | null }[]>(
          `WITH agg AS (
             SELECT monitor_id,
                    (checked_at AT TIME ZONE 'UTC')::date AS d,
                    count(*)::int AS checks,
                    count(*) FILTER (WHERE result = '${CheckResult.SUCCESS}')::int AS ok
             FROM monitor_checks
             WHERE monitor_id = ANY($1::uuid[]) AND checked_at >= $2 AND checked_at <= $3
             GROUP BY 1, 2
           )
           SELECT m.id AS monitor_id,
                  to_char(s.d, 'YYYY-MM-DD') AS date,
                  ${uptimeSql('coalesce(a.ok, 0)', 'coalesce(a.checks, 0)')} AS uptime
           FROM unnest($1::uuid[]) AS m(id)
           CROSS JOIN generate_series($4::date, $5::date, interval '1 day') AS s(d)
           LEFT JOIN agg a ON a.monitor_id = m.id AND a.d = s.d::date
           ORDER BY m.id, s.d`,
          [ids, new Date(firstDay), now, isoDay(firstDay), isoDay(today)],
        )
      : [];

    const totals = ids.length
      ? await this.db.query<{ monitor_id: string; uptime: string | null }[]>(
          `SELECT monitor_id,
                  ${uptimeSql(`count(*) FILTER (WHERE result = '${CheckResult.SUCCESS}')`, 'count(*)')} AS uptime
           FROM monitor_checks
           WHERE monitor_id = ANY($1::uuid[]) AND checked_at >= $2 AND checked_at <= $3
           GROUP BY monitor_id`,
          [ids, new Date(firstDay), now],
        )
      : [];

    const dailyBy = new Map<string, { date: string; uptimePercentage: number | null }[]>();
    for (const r of daily) {
      const list = dailyBy.get(r.monitor_id) ?? [];
      list.push({ date: r.date, uptimePercentage: num(r.uptime) });
      dailyBy.set(r.monitor_id, list);
    }
    const uptimeBy = new Map(totals.map((r) => [r.monitor_id, num(r.uptime)]));

    const INCIDENT_COLUMNS = 'title, status, severity, started_at, resolved_at, duration_seconds';
    const active = ids.length
      ? await this.db.query<IncidentRow[]>(
          `SELECT ${INCIDENT_COLUMNS} FROM incidents
           WHERE monitor_id = ANY($1::uuid[]) AND status = '${IncidentStatus.OPEN}'
           ORDER BY started_at DESC`,
          [ids],
        )
      : [];
    // Resolved in the last 14 days (by resolution time, so a long outage that just ended shows).
    const recent = ids.length
      ? await this.db.query<IncidentRow[]>(
          `SELECT ${INCIDENT_COLUMNS} FROM incidents
           WHERE monitor_id = ANY($1::uuid[]) AND status = '${IncidentStatus.RESOLVED}'
             AND resolved_at >= $2
           ORDER BY resolved_at DESC
           LIMIT ${RECENT_INCIDENT_LIMIT}`,
          [ids, new Date(now.getTime() - RECENT_INCIDENT_DAYS * DAY_MS)],
        )
      : [];

    return {
      workspace: { name: workspace.name },
      overallStatus: overallStatus(monitors.map((m) => m.status)),
      monitors: monitors.map((m) => ({
        name: m.name,
        status: m.status,
        uptime90d: uptimeBy.get(m.id) ?? null,
        daily: dailyBy.get(m.id) ?? [],
      })),
      activeIncidents: active.map(toPublicIncident),
      recentIncidents: recent.map(toPublicIncident),
    };
  }
}
