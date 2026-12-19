import { Controller, Get, Query } from '@nestjs/common';
import type { MonitorMetricsDto, MonitorUptimeDto } from '@pulsewatch/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { monitorIdParam } from './checks.controller';
import { MetricsQueryDto } from './metrics-query.dto';
import { MetricsService } from './metrics.service';

@Controller('monitors/:id')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get('metrics')
  getMetrics(
    @CurrentUser() user: AuthUser,
    @monitorIdParam() monitorId: string,
    @Query() query: MetricsQueryDto,
  ): Promise<MonitorMetricsDto> {
    return this.metrics.metrics(user.workspaceId, monitorId, query.range);
  }

  @Get('uptime')
  getUptime(
    @CurrentUser() user: AuthUser,
    @monitorIdParam() monitorId: string,
  ): Promise<MonitorUptimeDto> {
    return this.metrics.uptime(user.workspaceId, monitorId);
  }
}
