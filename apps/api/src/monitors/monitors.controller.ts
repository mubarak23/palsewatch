import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { MonitorDto, Paginated } from '@pulsewatch/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CreateMonitorDto, ListMonitorsQueryDto, UpdateMonitorDto } from './dto/monitor.dto';
import { MonitorsService } from './monitors.service';

/** A malformed id can't match any monitor: answer 404 like any other unknown id. */
const MonitorId = () =>
  Param(
    'id',
    new ParseUUIDPipe({ exceptionFactory: () => new NotFoundException('Monitor not found') }),
  );

@Controller('monitors')
export class MonitorsController {
  constructor(private readonly monitors: MonitorsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateMonitorDto): Promise<MonitorDto> {
    return this.monitors.create(user.workspaceId, dto);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: ListMonitorsQueryDto,
  ): Promise<Paginated<MonitorDto>> {
    return this.monitors.list(user.workspaceId, query);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @MonitorId() id: string): Promise<MonitorDto> {
    return this.monitors.get(user.workspaceId, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @MonitorId() id: string,
    @Body() dto: UpdateMonitorDto,
  ): Promise<MonitorDto> {
    return this.monitors.update(user.workspaceId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @MonitorId() id: string): Promise<void> {
    return this.monitors.remove(user.workspaceId, id);
  }

  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  pause(@CurrentUser() user: AuthUser, @MonitorId() id: string): Promise<MonitorDto> {
    return this.monitors.pause(user.workspaceId, id);
  }

  @Post(':id/resume')
  @HttpCode(HttpStatus.OK)
  resume(@CurrentUser() user: AuthUser, @MonitorId() id: string): Promise<MonitorDto> {
    return this.monitors.resume(user.workspaceId, id);
  }

  @Post(':id/check-now')
  @HttpCode(HttpStatus.ACCEPTED)
  checkNow(@CurrentUser() user: AuthUser, @MonitorId() id: string): Promise<{ queued: true }> {
    return this.monitors.checkNow(user.workspaceId, id);
  }
}
