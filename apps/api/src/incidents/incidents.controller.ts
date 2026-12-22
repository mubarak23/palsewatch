import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import type {
  IncidentDetailDto,
  IncidentEventDto,
  IncidentListItemDto,
  Paginated,
} from '@pulsewatch/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { IncidentsQueryDto } from './incidents-query.dto';
import { IncidentsService } from './incidents.service';

const incidentId = () =>
  Param(
    'id',
    new ParseUUIDPipe({ exceptionFactory: () => new NotFoundException('Incident not found') }),
  );

@Controller('incidents')
export class IncidentsController {
  constructor(private readonly incidents: IncidentsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: IncidentsQueryDto,
  ): Promise<Paginated<IncidentListItemDto>> {
    return this.incidents.list(user.workspaceId, query);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @incidentId() id: string): Promise<IncidentDetailDto> {
    return this.incidents.get(user.workspaceId, id);
  }

  @Get(':id/events')
  events(@CurrentUser() user: AuthUser, @incidentId() id: string): Promise<IncidentEventDto[]> {
    return this.incidents.events(user.workspaceId, id);
  }
}
