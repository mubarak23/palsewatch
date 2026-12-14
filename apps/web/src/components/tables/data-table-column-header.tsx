import type { Column } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Clickable sortable header. Toggles asc ↔ desc (no "unsorted" state). */
export function DataTableColumnHeader<TData, TValue>({
  column,
  title,
  className,
}: {
  column: Column<TData, TValue>;
  title: string;
  className?: string;
}) {
  if (!column.getCanSort()) return <span className={className}>{title}</span>;

  const sorted = column.getIsSorted();
  const Icon = sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ChevronsUpDown;

  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn('-ml-3 h-8 data-[sorted=true]:text-foreground', className)}
      data-sorted={!!sorted}
      onClick={() => column.toggleSorting(sorted === 'asc')}
    >
      {title}
      <Icon className={cn('size-3.5', !sorted && 'text-muted-foreground/60')} aria-hidden />
      <span className="sr-only">
        {sorted === 'asc'
          ? ', sorted ascending'
          : sorted === 'desc'
            ? ', sorted descending'
            : ', not sorted'}
      </span>
    </Button>
  );
}
