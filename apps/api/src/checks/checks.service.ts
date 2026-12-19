import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { MonitorCheckDetailDto, MonitorCheckDto, Paginated } from '@pulsewatch/shared';
import { Repository } from 'typeorm';
import { offsetOf, paginated } from '../common/dto/pagination.dto';
import { Monitor, MonitorCheck } from '../database/entities';
import type { ChecksQueryDto } from './checks-query.dto';

const toDto = (c: MonitorCheck): MonitorCheckDto => ({
  id: c.id,
  monitorId: c.monitorId,
  result: c.result,
  httpStatus: c.httpStatus,
  responseTimeMs: c.responseTimeMs,
  errorType: c.errorType,
  errorMessage: c.errorMessage,
  checkedAt: c.checkedAt.toISOString(),
});

/** Check history queries. Metrics SQL arrives in Phase 4. */
@Injectable()
export class ChecksService {
  constructor(
    @InjectRepository(Monitor) private readonly monitors: Repository<Monitor>,
    @InjectRepository(MonitorCheck) private readonly checks: Repository<MonitorCheck>,
  ) {}

  /** Newest first; uses the (monitor_id, checked_at DESC) index. */
  async list(
    workspaceId: string,
    monitorId: string,
    q: ChecksQueryDto,
  ): Promise<Paginated<MonitorCheckDto>> {
    await this.assertMonitor(workspaceId, monitorId);
    const qb = this.checks
      .createQueryBuilder('c')
      .where('c.monitorId = :monitorId', { monitorId })
      .orderBy('c.checkedAt', 'DESC')
      .addOrderBy('c.id', 'DESC')
      .skip(offsetOf(q.page, q.limit))
      .take(q.limit);
    if (q.result) qb.andWhere('c.result = :result', { result: q.result });
    if (q.from) qb.andWhere('c.checkedAt >= :from', { from: q.from });
    if (q.to) qb.andWhere('c.checkedAt <= :to', { to: q.to });

    const [rows, total] = await qb.getManyAndCount();
    return paginated(rows.map(toDto), total, q.page, q.limit);
  }

  async get(
    workspaceId: string,
    monitorId: string,
    checkId: string,
  ): Promise<MonitorCheckDetailDto> {
    await this.assertMonitor(workspaceId, monitorId);
    const check = await this.checks.findOneBy({ id: checkId, monitorId });
    if (!check) throw new NotFoundException('Check not found');
    return { ...toDto(check), diagnostics: check.diagnostics };
  }

  /** 404 for unknown monitors and for another workspace's (spec §0 rule 3). */
  private async assertMonitor(workspaceId: string, monitorId: string): Promise<void> {
    if (!(await this.monitors.existsBy({ id: monitorId, workspaceId }))) {
      throw new NotFoundException('Monitor not found');
    }
  }
}
