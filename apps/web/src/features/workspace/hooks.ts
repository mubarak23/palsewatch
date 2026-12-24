'use client';

import type { AuthResponse, WorkspaceDto } from '@pulsewatch/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { qk } from '@/lib/query-keys';
import { workspaceApi } from './api';

/** PATCH /workspace; the saved workspace replaces the one in the cached session. */
export function useUpdateWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: workspaceApi.update,
    onSuccess: (workspace: WorkspaceDto) => {
      queryClient.setQueryData<AuthResponse>(qk.me, (me) => (me ? { ...me, workspace } : me));
    },
  });
}
