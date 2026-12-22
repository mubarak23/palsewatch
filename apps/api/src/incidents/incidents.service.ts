import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  CheckResult,
  type IncidentDetailDto,
  type IncidentEventDto,
  type IncidentListItemDto,
  type Paginated,
} from '@pulsewatch/shared';
import { Between, Repository } from 'typeorm';
import { offsetOf, paginated } from '../common/dto/pagination.dto';
import { Incident, IncidentEvent, MonitorCheck } from '../database/entities';
import { toIncidentItem, type IncidentWithMonitor } from './incident-item';
import type { IncidentsQueryDto } from './incidents-query.dto';

/** Failed checks shown on an incident's page (spec §6.4). */
export const CHECKS_DURING_LIMIT = 50;

@Injectable()
export class IncidentsService {
  constructor(
    @InjectRepository(Incident) private readonly incidents: Repository<Incident>,
    @InjectRepository(IncidentEvent) private readonly incidentEvents: Repository<IncidentEvent>,
    @InjectRepository(MonitorCheck) private readonly checks: Repository<MonitorCheck>,
  ) {}

  /** Most recently started first. */
  async list(workspaceId: string, q: IncidentsQueryDto): Promise<Paginated<IncidentListItemDto>> {
    const qb = this.incidents
      .createQueryBuilder('i')
      .innerJoinAndSelect('i.monitor', 'm')
      .where('i.workspaceId = :workspaceId', { workspaceId })
      .orderBy('i.startedAt', 'DESC')
      .addOrderBy('i.id', 'DESC')
      .skip(offsetOf(q.page, q.limit))
      .take(q.limit);
    if (q.status) qb.andWhere('i.status = :status', { status: q.status });
    if (q.monitorId) qb.andWhere('i.monitorId = :monitorId', { monitorId: q.monitorId });
    if (q.from) qb.andWhere('i.startedAt >= :from', { from: q.from });
    if (q.to) qb.andWhere('i.startedAt <= :to', { to: q.to });

    const [rows, total] = await qb.getManyAndCount();
    return paginated(
      rows.map((i) => toIncidentItem(i as IncidentWithMonitor)),
      total,
      q.page,
      q.limit,
    );
  }

  /** The incident plus its failed checks (newest first, at most 50) from start to resolve. */
  async get(workspaceId: string, id: string): Promise<IncidentDetailDto> {
    const incident = await this.find(workspaceId, id);
    const end = incident.resolvedAt ?? new Date();
    const failed = await this.checks.find({
      where: {
        monitorId: incident.monitorId,
        result: CheckResult.FAILURE,
        checkedAt: Between(incident.startedAt, end),
      },
      order: { checkedAt: 'DESC', id: 'DESC' },
      take: CHECKS_DURING_LIMIT,
    });
    return {
      ...toIncidentItem(incident),
      checksDuring: failed.map((c) => ({
        id: c.id,
        monitorId: c.monitorId,
        result: c.result,
        httpStatus: c.httpStatus,
        responseTimeMs: c.responseTimeMs,
        errorType: c.errorType,
        errorMessage: c.errorMessage,
        checkedAt: c.checkedAt.toISOString(),
      })),
    };
  }

  /**
   * Timeline, oldest first. Events written together share a timestamp; the event type enum
   * is declared in lifecycle order, so it breaks those ties correctly.
   */
  async events(workspaceId: string, id: string): Promise<IncidentEventDto[]> {
    await this.find(workspaceId, id);
    const rows = await this.incidentEvents
      .createQueryBuilder('e')
      .where('e.incidentId = :id', { id })
      .orderBy('e.createdAt', 'ASC')
      .addOrderBy('e.eventType', 'ASC')
      .addOrderBy('e.id', 'ASC')
      .getMany();
    return rows.map((e) => ({
      id: e.id,
      incidentId: e.incidentId,
      eventType: e.eventType,
      message: e.message,
      metadata: e.metadata,
      createdAt: e.createdAt.toISOString(),
    }));
  }

  /** 404 for unknown incidents and for another workspace's (spec §0 rule 3). */
  private async find(workspaceId: string, id: string): Promise<IncidentWithMonitor> {
    const incident = await this.incidents.findOne({
      where: { id, workspaceId },
      relations: { monitor: true },
    });
    if (!incident) throw new NotFoundException('Incident not found');
    return incident as IncidentWithMonitor;
  }
}
