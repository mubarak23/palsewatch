import { Body, Controller, Patch } from '@nestjs/common';
import type { WorkspaceDto } from '@pulsewatch/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UpdateWorkspaceDto } from './dto/update-workspace.dto';
import { WorkspacesService } from './workspaces.service';

@Controller('workspace')
export class WorkspaceController {
  constructor(private readonly workspaces: WorkspacesService) {}

  /** The current user's workspace (one per user in the MVP). */
  @Patch()
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateWorkspaceDto): Promise<WorkspaceDto> {
    return this.workspaces.update(user.workspaceId, dto);
  }
}
