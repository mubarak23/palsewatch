import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import type { MonitorCheckDetailDto, MonitorCheckDto, Paginated } from '@pulsewatch/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ChecksQueryDto } from './checks-query.dto';
import { ChecksService } from './checks.service';

const uuid = (name: string, what: string) =>
  Param(
    name,
    new ParseUUIDPipe({ exceptionFactory: () => new NotFoundException(`${what} not found`) }),
  );

/** `:id` as a monitor UUID; anything else is a 404, like an unknown monitor. */
export const monitorIdParam = () => uuid('id', 'Monitor');

@Controller('monitors/:id/checks')
export class ChecksController {
  constructor(private readonly checks: ChecksService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @monitorIdParam() monitorId: string,
    @Query() query: ChecksQueryDto,
  ): Promise<Paginated<MonitorCheckDto>> {
    return this.checks.list(user.workspaceId, monitorId, query);
  }

  @Get(':checkId')
  get(
    @CurrentUser() user: AuthUser,
    @monitorIdParam() monitorId: string,
    @uuid('checkId', 'Check') checkId: string,
  ): Promise<MonitorCheckDetailDto> {
    return this.checks.get(user.workspaceId, monitorId, checkId);
  }
}
