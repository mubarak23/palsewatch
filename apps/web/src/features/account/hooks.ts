'use client';

import type { AuthResponse, UserDto } from '@pulsewatch/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { qk } from '@/lib/query-keys';
import { accountApi } from './api';

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: accountApi.changePassword,
    // qk.me holds { user, workspace }: patch the user in place. Don't clear() the cache,
    // the session is unchanged and other pages' data is still valid.
    onSuccess: (user: UserDto) =>
      queryClient.setQueryData<AuthResponse>(qk.me, (old) => old && { ...old, user }),
  });
}
