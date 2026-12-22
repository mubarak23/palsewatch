'use client';

import type {
  AlertChannelDto,
  CreateAlertChannelInput,
  UpdateAlertChannelInput,
} from '@pulsewatch/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/form-errors';
import { qk } from '@/lib/query-keys';
import { alertsApi } from './api';

/** Delay before refetching history after a test send (spec §10.4). */
export const TEST_REFETCH_DELAY_MS = 3000;

export function useChannels() {
  return useQuery({ queryKey: qk.alerts.channels, queryFn: alertsApi.channels });
}

export function useDeliveries(channelId: string | null, page: number, limit = 10) {
  return useQuery({
    queryKey: qk.alerts.deliveries(channelId ?? '', { page, limit }),
    queryFn: () => alertsApi.deliveries(channelId!, { page, limit }),
    enabled: !!channelId,
    placeholderData: keepPreviousData,
  });
}

export function useCreateChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAlertChannelInput) => alertsApi.create(body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk.alerts.channels }),
  });
}

export function useUpdateChannel(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateAlertChannelInput) => alertsApi.update(id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk.alerts.channels }),
  });
}

/** Patches one channel in the cached list; returns the previous list for rollback. */
function patchChannels(
  queryClient: ReturnType<typeof useQueryClient>,
  fn: (list: AlertChannelDto[]) => AlertChannelDto[],
) {
  const previous = queryClient.getQueryData<AlertChannelDto[]>(qk.alerts.channels);
  queryClient.setQueryData<AlertChannelDto[]>(qk.alerts.channels, (old) => (old ? fn(old) : old));
  return previous;
}

/** Enable switch: flips immediately, rolls back with a toast on error. */
export function useToggleChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ channel, enabled }: { channel: AlertChannelDto; enabled: boolean }) =>
      alertsApi.update(channel.id, { enabled }),
    onMutate: async ({ channel, enabled }) => {
      await queryClient.cancelQueries({ queryKey: qk.alerts.channels });
      const previous = patchChannels(queryClient, (list) =>
        list.map((c) => (c.id === channel.id ? { ...c, enabled } : c)),
      );
      return { previous };
    },
    onError: (err, { channel, enabled }, ctx) => {
      queryClient.setQueryData(qk.alerts.channels, ctx?.previous);
      toast.error(`Could not ${enabled ? 'enable' : 'disable'} ${channel.name}`, {
        description: errorMessage(err),
      });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: qk.alerts.channels }),
  });
}

/** Delete: the card disappears immediately; a failure restores it with a toast. */
export function useDeleteChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (channel: AlertChannelDto) => alertsApi.remove(channel.id),
    onMutate: async (channel) => {
      await queryClient.cancelQueries({ queryKey: qk.alerts.channels });
      const previous = patchChannels(queryClient, (list) =>
        list.filter((c) => c.id !== channel.id),
      );
      return { previous };
    },
    onError: (err, channel, ctx) => {
      queryClient.setQueryData(qk.alerts.channels, ctx?.previous);
      toast.error(`Could not delete ${channel.name}`, { description: errorMessage(err) });
    },
    onSuccess: (_data, channel) => toast.success(`${channel.name} deleted`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: qk.alerts.channels }),
  });
}

/** Test send: toast, then refetch the channel and its history once it has likely run. */
export function useTestChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (channel: AlertChannelDto) => alertsApi.test(channel.id),
    onSuccess: (_data, channel) => {
      toast.success('Test notification queued', { description: `Sending to ${channel.name}` });
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: qk.alerts.channels });
        void queryClient.invalidateQueries({ queryKey: ['alerts', 'deliveries', channel.id] });
      }, TEST_REFETCH_DELAY_MS);
    },
    onError: (err, channel) =>
      toast.error(`Could not send a test to ${channel.name}`, { description: errorMessage(err) }),
  });
}
