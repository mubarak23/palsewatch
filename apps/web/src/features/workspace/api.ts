import type { UpdateWorkspaceInput, WorkspaceDto } from '@pulsewatch/shared';
import { apiFetch } from '@/lib/api-client';

export const workspaceApi = {
  update: (body: UpdateWorkspaceInput) =>
    apiFetch<WorkspaceDto>('/workspace', { method: 'PATCH', body }),
};
