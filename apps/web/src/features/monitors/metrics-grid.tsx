import type { MonitorMetricsDto } from '@pulsewatch/shared';
import { StatCard } from '@/features/dashboard/stat-card';
import { formatMs, formatUptime } from '@/lib/format';

export function MetricsGrid({ metrics }: { metrics: MonitorMetricsDto | undefined }) {
  const loading = !metrics;
  const uptime = metrics?.uptimePercentage ?? null;
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
      <StatCard label="Avg" value={formatMs(metrics?.avgMs)} loading={loading} />
      <StatCard label="Min" value={formatMs(metrics?.minMs)} loading={loading} />
      <StatCard label="Max" value={formatMs(metrics?.maxMs)} loading={loading} />
      <StatCard label="P95" value={formatMs(metrics?.p95Ms)} loading={loading} />
      <StatCard
        label="Uptime"
        value={formatUptime(uptime)}
        accent={uptime !== null && uptime < 99 ? 'danger' : 'default'}
        loading={loading}
      />
      <StatCard
        label="Total checks"
        value={metrics?.totalChecks.toLocaleString()}
        hint={metrics ? `${metrics.failedChecks} failed` : undefined}
        loading={loading}
      />
    </div>
  );
}
