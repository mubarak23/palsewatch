import { Controller, Get, Query } from '@nestjs/common';
import type {
  DashboardOverviewDto,
  DashboardResponseTimesDto,
  IncidentListItemDto,
  LatestCheckDto,
} from '@pulsewatch/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  DashboardRangeQueryDto,
  LatestChecksQueryDto,
  RecentIncidentsQueryDto,
} from './dashboard-query.dto';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('overview')
  overview(
    @CurrentUser() user: AuthUser,
    @Query() q: DashboardRangeQueryDto,
  ): Promise<DashboardOverviewDto> {
    return this.dashboard.overview(user.workspaceId, q.range);
  }

  @Get('response-times')
  responseTimes(
    @CurrentUser() user: AuthUser,
    @Query() q: DashboardRangeQueryDto,
  ): Promise<DashboardResponseTimesDto> {
    return this.dashboard.responseTimes(user.workspaceId, q.range);
  }

  @Get('recent-incidents')
  recentIncidents(
    @CurrentUser() user: AuthUser,
    @Query() q: RecentIncidentsQueryDto,
  ): Promise<IncidentListItemDto[]> {
    return this.dashboard.recentIncidents(user.workspaceId, q.limit);
  }

  @Get('latest-checks')
  latestChecks(
    @CurrentUser() user: AuthUser,
    @Query() q: LatestChecksQueryDto,
  ): Promise<LatestCheckDto[]> {
    return this.dashboard.latestChecks(user.workspaceId, q.limit);
  }
}
