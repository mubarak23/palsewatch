import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type StatAccent = 'default' | 'success' | 'danger';

const ACCENT: Record<StatAccent, { value: string; icon: string }> = {
  default: { value: '', icon: 'bg-muted text-muted-foreground' },
  success: { value: 'text-status-up', icon: 'bg-status-up/10 text-status-up' },
  danger: { value: 'text-status-down', icon: 'bg-status-down/10 text-status-down' },
};

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  accent = 'default',
  loading = false,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  accent?: StatAccent;
  loading?: boolean;
  className?: string;
}) {
  const styles = ACCENT[accent];

  return (
    <Card className={cn('gap-0 py-0', accent === 'danger' && 'border-status-down/40', className)}>
      <CardContent className="flex items-start justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm text-muted-foreground">{label}</p>
          {loading ? (
            <Skeleton className="h-8 w-20" />
          ) : (
            <p className={cn('text-2xl font-semibold tabular-nums tracking-tight', styles.value)}>
              {value}
            </p>
          )}
          {hint &&
            (loading ? (
              <Skeleton className="h-4 w-24" />
            ) : (
              <p className="truncate text-xs text-muted-foreground">{hint}</p>
            ))}
        </div>
        {Icon && (
          <span
            className={cn(
              'hidden size-9 shrink-0 items-center justify-center rounded-md sm:flex',
              styles.icon,
            )}
          >
            <Icon className="size-4" aria-hidden />
          </span>
        )}
      </CardContent>
    </Card>
  );
}
