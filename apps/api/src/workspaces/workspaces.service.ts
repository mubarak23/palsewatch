import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { WorkspaceDto } from '@pulsewatch/shared';
import { Repository } from 'typeorm';
import { Workspace } from '../database/entities';
import { StatusPageCache } from '../public/status-page-cache';
import type { UpdateWorkspaceDto } from './dto/update-workspace.dto';

export const toWorkspaceDto = (w: Workspace): WorkspaceDto => ({
  id: w.id,
  name: w.name,
  slug: w.slug,
  statusPageEnabled: w.statusPageEnabled,
});

@Injectable()
export class WorkspacesService {
  constructor(
    @InjectRepository(Workspace) private readonly workspaces: Repository<Workspace>,
    private readonly statusCache: StatusPageCache,
  ) {}

  async findById(id: string): Promise<Workspace> {
    const workspace = await this.workspaces.findOneBy({ id });
    if (!workspace) throw new NotFoundException('Workspace not found');
    return workspace;
  }

  async update(id: string, dto: UpdateWorkspaceDto): Promise<WorkspaceDto> {
    const workspace = await this.findById(id);
    if (dto.name !== undefined) workspace.name = dto.name;
    if (dto.statusPageEnabled !== undefined) workspace.statusPageEnabled = dto.statusPageEnabled;
    const saved = await this.workspaces.save(workspace);
    // The name and the on/off switch are on the public page; don't serve them stale.
    await this.statusCache.invalidate(saved.slug);
    return toWorkspaceDto(saved);
  }
}
