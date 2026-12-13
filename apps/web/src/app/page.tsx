'use client';

import type { HealthResponse } from '@pulsewatch/shared';
import { useQuery } from '@tanstack/react-query';
import { Activity, RefreshCw } from 'lucide-react';
import { ThemeToggle } from '@/components/layout/theme-toggle';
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

/** Temporary landing page: verifies web → Next rewrite → API → Postgres/Redis wiring. */
export default function HomePage() {
  const health = useQuery({
    queryKey: qk.health,
    queryFn: () => apiFetch<HealthResponse>('/health'),
    retry: false,
  });

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 py-12">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="size-6 text-status-up" aria-hidden />
          <h1 className="text-xl font-semibold">PulseWatch</h1>
        </div>
        <ThemeToggle />
      </header>

      <Card>
        <CardHeader>
          <CardTitle>System status</CardTitle>
          <CardDescription>
            Base setup check: <code className="font-mono text-xs">GET /api/health</code>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {health.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
            </div>
          ) : health.isError ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-destructive">
                API unreachable: {health.error.message}. Is <code>pnpm dev</code> running?
              </p>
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
    </main>
  );
}
