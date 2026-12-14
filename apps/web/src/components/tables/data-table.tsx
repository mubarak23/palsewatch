'use client';

import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  type OnChangeFn,
  type Row,
  type RowData,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- generics must match the library's declaration
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Applied to both the header and body cells, e.g. 'hidden md:table-cell'. */
    className?: string;
  }
}

/**
 * Generic table over TanStack Table. Sorting and pagination are server-side:
 * the parent owns the state (usually URL search params) and refetches.
 */
export function DataTable<TData>({
  columns,
  data,
  getRowId,
  sorting,
  onSortingChange,
  isLoading = false,
  skeletonRows = 5,
  emptyState,
  onRowClick,
  isRowClickable,
  getRowLabel,
  caption,
  className,
}: {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  getRowId?: (row: TData) => string;
  sorting?: SortingState;
  onSortingChange?: OnChangeFn<SortingState>;
  isLoading?: boolean;
  skeletonRows?: number;
  emptyState?: ReactNode;
  /** Makes rows clickable and keyboard-activatable (Enter). */
  onRowClick?: (row: TData) => void;
  /** Limit clickability to some rows (e.g. failed checks only). Defaults to all rows. */
  isRowClickable?: (row: TData) => boolean;
  /** Accessible name for clickable rows, e.g. "Open Payment API". */
  getRowLabel?: (row: TData) => string;
  caption?: string;
  className?: string;
}) {
  const table = useReactTable({
    data,
    columns,
    getRowId,
    state: { sorting: sorting ?? [] },
    onSortingChange,
    manualSorting: true,
    manualPagination: true,
    enableSortingRemoval: false,
    enableMultiSort: false,
    getCoreRowModel: getCoreRowModel(),
  });

  const visibleColumns = table.getVisibleLeafColumns();

  const rowProps = (row: Row<TData>) =>
    onRowClick && (isRowClickable?.(row.original) ?? true)
      ? {
          role: 'link' as const,
          tabIndex: 0,
          'aria-label': getRowLabel?.(row.original),
          className: 'cursor-pointer focus-visible:bg-muted/60 focus-visible:outline-none',
          onClick: () => onRowClick(row.original),
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(row.original);
          },
        }
      : {};

  return (
    <div className={cn('overflow-hidden rounded-lg border', className)}>
      <Table>
        {caption && <caption className="sr-only">{caption}</caption>}
        <TableHeader className="bg-muted/40">
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="hover:bg-transparent">
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                return (
                  <TableHead
                    key={header.id}
                    className={header.column.columnDef.meta?.className}
                    aria-sort={
                      header.column.getCanSort()
                        ? sorted === 'asc'
                          ? 'ascending'
                          : sorted === 'desc'
                            ? 'descending'
                            : 'none'
                        : undefined
                    }
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {isLoading ? (
            Array.from({ length: skeletonRows }, (_, i) => (
              <TableRow key={`skeleton-${i}`} className="hover:bg-transparent">
                {visibleColumns.map((col) => (
                  <TableCell key={col.id} className={col.columnDef.meta?.className}>
                    <Skeleton className="h-5 w-full max-w-40" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : table.getRowModel().rows.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={visibleColumns.length} className="p-0">
                {emptyState ?? (
                  <p className="py-10 text-center text-sm text-muted-foreground">No results.</p>
                )}
              </TableCell>
            </TableRow>
          ) : (
            table.getRowModel().rows.map((row) => (
              <TableRow key={row.id} {...rowProps(row)}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id} className={cell.column.columnDef.meta?.className}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
