'use client';

import type { HealthResponse } from '@pulsewatch/shared';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api-client';
import { qk } from '@/lib/query-keys';

function StatusRow({ label, up }: { label: string; up: boolean }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-sm">{label}</span>
      <Badge
        variant="outline"
        className={up ? 'border-status-up text-status-up' : 'border-status-down text-status-down'}
      >
        {up ? 'UP' : 'DOWN'}
      </Badge>
    </div>
  );
}

/** Backend health (`GET /api/health`): API, PostgreSQL, Redis. */
export function SystemStatusCard() {
  const health = useQuery({
    queryKey: qk.health,
    queryFn: () => apiFetch<HealthResponse>('/health'),
    retry: false,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>System status</CardTitle>
        <CardDescription>Backend services this app depends on.</CardDescription>
      </CardHeader>
      <CardContent>
        {health.isPending ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading system status">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
          </div>
        ) : health.isError ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-destructive">API unreachable: {health.error.message}</p>
            <Button variant="outline" size="sm" onClick={() => void health.refetch()}>
              <RefreshCw /> Retry
            </Button>
          </div>
        ) : (
          <div className="divide-y">
            <StatusRow label="API" up />
            <StatusRow label="PostgreSQL" up={health.data.db === 'up'} />
            <StatusRow label="Redis" up={health.data.redis === 'up'} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
