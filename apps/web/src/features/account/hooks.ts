'use client';

import type { AuthResponse, UserDto } from '@pulsewatch/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { qk } from '@/lib/query-keys';
import { accountApi } from './api';

/** Puts the returned user into the cached session ({ user, workspace }), leaving the rest. */
function useSetCachedUser() {
  const queryClient = useQueryClient();
  return (user: UserDto) =>
    queryClient.setQueryData<AuthResponse>(qk.me, (old) => old && { ...old, user });
}

export function useUpdateProfile() {
  const setCachedUser = useSetCachedUser();
  return useMutation({ mutationFn: accountApi.updateProfile, onSuccess: setCachedUser });
}

export function useChangePassword() {
  const setCachedUser = useSetCachedUser();
  // Don't clear() the cache: the session is unchanged and other pages' data is still valid.
  return useMutation({ mutationFn: accountApi.changePassword, onSuccess: setCachedUser });
}
