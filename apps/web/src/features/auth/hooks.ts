'use client';

import type { AuthResponse } from '@pulsewatch/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { qk } from '@/lib/query-keys';
import { authApi } from './api';

export function useMe() {
  return useQuery({ queryKey: qk.me, queryFn: authApi.me, staleTime: 5 * 60_000 });
}

function useSessionMutationOptions() {
  const queryClient = useQueryClient();
  return {
    onSuccess: (session: AuthResponse) => {
      // Drop any data cached for a previous session, then seed the new one.
      queryClient.clear();
      queryClient.setQueryData(qk.me, session);
    },
  };
}

export function useLogin() {
  return useMutation({ mutationFn: authApi.login, ...useSessionMutationOptions() });
}

export function useRegister() {
  return useMutation({ mutationFn: authApi.register, ...useSessionMutationOptions() });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      queryClient.clear();
      router.push('/login');
    },
  });
}
