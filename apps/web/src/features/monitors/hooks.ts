'use client';

import {
  type CreateMonitorInput,
  type MetricsRange,
  type MonitorDto,
  type MonitorListQuery,
  MonitorStatus,
  type Paginated,
  type UpdateMonitorInput,
} from '@pulsewatch/shared';
import {
  keepPreviousData,
  type QueryKey,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/form-errors';
import { qk } from '@/lib/query-keys';
import { type ChecksQuery, monitorsApi } from './api';

// ---------- Queries ----------

export function useMonitors(query: MonitorListQuery) {
  return useQuery({
    queryKey: qk.monitors.list(query),
    queryFn: () => monitorsApi.list(query),
    placeholderData: keepPreviousData,
  });
}

export function useMonitor(id: string) {
  return useQuery({ queryKey: qk.monitors.detail(id), queryFn: () => monitorsApi.get(id) });
}

export function useMonitorChecks(id: string, query: ChecksQuery, enabled = true) {
  return useQuery({
    queryKey: qk.monitors.checks(id, { ...query }),
    queryFn: () => monitorsApi.checks(id, query),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useMonitorCheck(id: string, checkId: string | null) {
  return useQuery({
    queryKey: ['monitors', id, 'check', checkId],
    queryFn: () => monitorsApi.check(id, checkId ?? ''),
    enabled: !!checkId,
  });
}

export function useMonitorMetrics(id: string, range: MetricsRange) {
  return useQuery({
    queryKey: qk.monitors.metrics(id, range),
    queryFn: () => monitorsApi.metrics(id, range),
    placeholderData: keepPreviousData,
  });
}

export function useMonitorUptime(id: string) {
  return useQuery({ queryKey: qk.monitors.uptime(id), queryFn: () => monitorsApi.uptime(id) });
}

// ---------- Mutations ----------

function useInvalidateMonitors() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.monitors.all }),
      queryClient.invalidateQueries({ queryKey: qk.dashboard.all }),
    ]);
}

export function useCreateMonitor() {
  const invalidate = useInvalidateMonitors();
  return useMutation({
    mutationFn: (body: CreateMonitorInput) => monitorsApi.create(body),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateMonitor(id: string) {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateMonitors();
  return useMutation({
    mutationFn: (body: UpdateMonitorInput) => monitorsApi.update(id, body),
    onSuccess: (monitor) => {
      queryClient.setQueryData(qk.monitors.detail(id), monitor);
      return invalidate();
    },
  });
}

type Snapshot = [QueryKey, unknown][];

function snapshot(queryClient: ReturnType<typeof useQueryClient>, id: string): Snapshot {
  return [
    ...queryClient.getQueriesData({ queryKey: qk.monitors.lists }),
    [qk.monitors.detail(id), queryClient.getQueryData(qk.monitors.detail(id))],
  ];
}

function restore(queryClient: ReturnType<typeof useQueryClient>, snap: Snapshot | undefined) {
  snap?.forEach(([key, data]) => queryClient.setQueryData(key, data));
}

/** Pause/resume with an optimistic status flip; rolls back with a toast on error. */
export function useTogglePause() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateMonitors();

  return useMutation({
    mutationFn: ({ monitor }: { monitor: MonitorDto }) =>
      monitor.status === MonitorStatus.PAUSED
        ? monitorsApi.resume(monitor.id)
        : monitorsApi.pause(monitor.id),
    onMutate: async ({ monitor }) => {
      await queryClient.cancelQueries({ queryKey: qk.monitors.all });
      const snap = snapshot(queryClient, monitor.id);
      const status =
        monitor.status === MonitorStatus.PAUSED ? MonitorStatus.PENDING : MonitorStatus.PAUSED;
      const patch = (m: MonitorDto) => (m.id === monitor.id ? { ...m, status } : m);

      queryClient.setQueriesData<Paginated<MonitorDto>>({ queryKey: qk.monitors.lists }, (old) =>
        old ? { ...old, data: old.data.map(patch) } : old,
      );
      queryClient.setQueryData<MonitorDto>(qk.monitors.detail(monitor.id), (old) =>
        old ? patch(old) : old,
      );
      return { snap };
    },
    onError: (err, { monitor }, ctx) => {
      restore(queryClient, ctx?.snap);
      const verb = monitor.status === MonitorStatus.PAUSED ? 'resume' : 'pause';
      toast.error(`Could not ${verb} ${monitor.name}`, { description: errorMessage(err) });
    },
    onSuccess: (_data, { monitor }) => {
      toast.success(
        monitor.status === MonitorStatus.PAUSED
          ? `${monitor.name} resumed`
          : `${monitor.name} paused`,
      );
    },
    onSettled: () => invalidate(),
  });
}

/** Delete with optimistic removal from cached lists; rolls back with a toast on error. */
export function useDeleteMonitor() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateMonitors();

  return useMutation({
    mutationFn: (monitor: MonitorDto) => monitorsApi.remove(monitor.id),
    onMutate: async (monitor) => {
      await queryClient.cancelQueries({ queryKey: qk.monitors.all });
      const snap = snapshot(queryClient, monitor.id);
      queryClient.setQueriesData<Paginated<MonitorDto>>({ queryKey: qk.monitors.lists }, (old) =>
        old && old.data.some((m) => m.id === monitor.id)
          ? {
              ...old,
              data: old.data.filter((m) => m.id !== monitor.id),
              meta: { ...old.meta, total: Math.max(0, old.meta.total - 1) },
            }
          : old,
      );
      return { snap };
    },
    onError: (err, monitor, ctx) => {
      restore(queryClient, ctx?.snap);
      toast.error(`Could not delete ${monitor.name}`, { description: errorMessage(err) });
    },
    onSuccess: (_data, monitor) => {
      queryClient.removeQueries({ queryKey: qk.monitors.detail(monitor.id) });
      toast.success(`${monitor.name} deleted`);
    },
    onSettled: () => invalidate(),
  });
}

export function useCheckNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (monitor: MonitorDto) => monitorsApi.checkNow(monitor.id),
    onSuccess: (_data, monitor) => {
      toast.success(`Check queued for ${monitor.name}`);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: qk.monitors.lists }),
        queryClient.invalidateQueries({ queryKey: qk.monitors.detail(monitor.id) }),
        queryClient.invalidateQueries({ queryKey: ['monitors', monitor.id] }),
        queryClient.invalidateQueries({ queryKey: qk.dashboard.all }),
      ]);
    },
    onError: (err, monitor) =>
      toast.error(`Could not run a check for ${monitor.name}`, { description: errorMessage(err) }),
  });
}
