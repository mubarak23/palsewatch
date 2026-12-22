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
import type { AlertChannelDto, AlertDeliveryDto, Paginated } from '@pulsewatch/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  CreateAlertChannelDto,
  DeliveriesQueryDto,
  UpdateAlertChannelDto,
} from './alert-channel.dto';
import { AlertsService } from './alerts.service';

const channelId = () =>
  Param(
    'id',
    new ParseUUIDPipe({ exceptionFactory: () => new NotFoundException('Alert channel not found') }),
  );

@Controller('alerts/channels')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<AlertChannelDto[]> {
    return this.alerts.list(user.workspaceId);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateAlertChannelDto,
  ): Promise<AlertChannelDto> {
    return this.alerts.create(user.workspaceId, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @channelId() id: string,
    @Body() dto: UpdateAlertChannelDto,
  ): Promise<AlertChannelDto> {
    return this.alerts.update(user.workspaceId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @channelId() id: string): Promise<void> {
    return this.alerts.remove(user.workspaceId, id);
  }

  @Post(':id/test')
  @HttpCode(HttpStatus.ACCEPTED)
  test(@CurrentUser() user: AuthUser, @channelId() id: string): Promise<{ queued: true }> {
    return this.alerts.test(user.workspaceId, id);
  }

  @Get(':id/deliveries')
  deliveries(
    @CurrentUser() user: AuthUser,
    @channelId() id: string,
    @Query() query: DeliveriesQueryDto,
  ): Promise<Paginated<AlertDeliveryDto>> {
    return this.alerts.listDeliveries(user.workspaceId, id, query);
  }
}
