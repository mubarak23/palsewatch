import {
  CheckResult,
  type IncidentEventDto,
  IncidentEventType,
  IncidentStatus,
  MonitorStatus,
} from '@pulsewatch/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { Sparkline } from '@/components/charts/sparkline';
import { UptimeBar, uptimeTone } from '@/components/charts/uptime-bar';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import { DataTable } from '@/components/tables/data-table';
import { DataTableColumnHeader } from '@/components/tables/data-table-column-header';
import { DataTablePagination } from '@/components/tables/data-table-pagination';
import { sortingToSortParam, sortParamToSorting } from '@/components/tables/sorting';
import { TooltipProvider } from '@/components/ui/tooltip';
import { StatCard } from '@/features/dashboard/stat-card';
import { IncidentTimeline } from '@/features/incidents/incident-timeline';

describe('StatusBadge', () => {
  it.each([
    [MonitorStatus.UP, 'Up'],
    [MonitorStatus.DOWN, 'Down'],
    [MonitorStatus.PAUSED, 'Paused'],
    [MonitorStatus.PENDING, 'Pending'],
    [CheckResult.FAILURE, 'Failure'],
    [IncidentStatus.RESOLVED, 'Resolved'],
  ])('%s → %s', (status, label) => {
    render(<StatusBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('pulses only for PENDING', () => {
    const { container, rerender } = render(<StatusBadge status={MonitorStatus.PENDING} />);
    expect(container.querySelector('.animate-ping')).not.toBeNull();
    rerender(<StatusBadge status={MonitorStatus.UP} />);
    expect(container.querySelector('.animate-ping')).toBeNull();
  });
});

describe('feedback', () => {
  it('ErrorState calls onRetry', () => {
    const onRetry = vi.fn();
    render(<ErrorState onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('EmptyState renders title, description and action', () => {
    render(
      <EmptyState
        title="Monitor your first API"
        description="Nothing here yet"
        action={<button>Create</button>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Monitor your first API' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
  });

  it('ConfirmDialog confirms and cancels', () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Delete monitor?"
        confirmLabel="Delete"
        destructive
        onConfirm={onConfirm}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Delete monitor?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('ConfirmDialog disables actions while pending', () => {
    render(
      <ConfirmDialog open onOpenChange={vi.fn()} title="Delete?" pending onConfirm={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('StatCard shows a skeleton while loading', () => {
    const { rerender } = render(<StatCard label="Total monitors" value={8} loading />);
    expect(screen.queryByText('8')).not.toBeInTheDocument();
    rerender(<StatCard label="Total monitors" value={8} />);
    expect(screen.getByText('8')).toBeInTheDocument();
  });
});

describe('charts', () => {
  it('uptimeTone thresholds', () => {
    expect(uptimeTone(100)).toBe('up');
    expect(uptimeTone(99.9)).toBe('up');
    expect(uptimeTone(99.89)).toBe('degraded');
    expect(uptimeTone(95)).toBe('degraded');
    expect(uptimeTone(94.99)).toBe('down');
    expect(uptimeTone(null)).toBe('none');
  });

  it('UptimeBar renders one labelled bar per day', () => {
    render(
      <TooltipProvider>
        <UptimeBar
          days={[
            { date: '2026-12-11', uptimePercentage: null },
            { date: '2026-12-12', uptimePercentage: 97.5 },
            { date: '2026-12-13', uptimePercentage: 100 },
          ]}
        />
      </TooltipProvider>,
    );
    const bars = screen.getAllByRole('listitem');
    expect(bars.map((b) => b.dataset.tone)).toEqual(['none', 'degraded', 'up']);
    expect(bars[1]).toHaveAccessibleName('Dec 12, 2026 (UTC): 97.50% uptime');
  });

  it('Sparkline handles data and no data', () => {
    const { rerender } = render(<Sparkline values={[100, 120, null, 90]} />);
    expect(screen.getByRole('img')).toHaveAccessibleName('Latency trend: 90–120 ms');
    rerender(<Sparkline values={[]} />);
    expect(screen.getByRole('img')).toHaveAccessibleName('Latency trend: no data');
  });
});

describe('IncidentTimeline', () => {
  const ev = (id: string, eventType: IncidentEventType, createdAt: string): IncidentEventDto => ({
    id,
    incidentId: 'inc',
    eventType,
    message: `${eventType} message`,
    metadata: null,
    createdAt,
  });

  it('renders events in ascending order with labels', () => {
    render(
      <IncidentTimeline
        events={[
          ev('3', IncidentEventType.INCIDENT_RESOLVED, '2026-12-13T10:20:00Z'),
          ev('1', IncidentEventType.CHECK_FAILED, '2026-12-13T10:00:00Z'),
          ev('2', IncidentEventType.INCIDENT_OPENED, '2026-12-13T10:01:00Z'),
        ]}
      />,
    );
    expect(screen.getAllByTestId('timeline-label').map((el) => el.textContent)).toEqual([
      'Check failed',
      'Incident opened',
      'Incident resolved',
    ]);
  });

  it('shows an empty message', () => {
    render(<IncidentTimeline events={[]} />);
    expect(screen.getByText('No events recorded yet.')).toBeInTheDocument();
  });
});

describe('DataTable', () => {
  interface Row {
    id: string;
    name: string;
  }
  const columns: ColumnDef<Row, unknown>[] = [
    {
      accessorKey: 'name',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
    },
  ];

  it('renders rows, empty state and loading skeletons', () => {
    const { rerender } = render(
      <DataTable columns={columns} data={[{ id: '1', name: 'Payment API' }]} />,
    );
    expect(screen.getByRole('cell', { name: 'Payment API' })).toBeInTheDocument();

    rerender(<DataTable columns={columns} data={[]} emptyState={<p>No monitors</p>} />);
    expect(screen.getByText('No monitors')).toBeInTheDocument();

    rerender(<DataTable columns={columns} data={[]} isLoading skeletonRows={3} />);
    expect(screen.getAllByRole('row')).toHaveLength(4); // header + 3 skeleton rows
  });

  it('emits server-side sorting changes from the header', () => {
    const onSortingChange = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={[]}
        sorting={[{ id: 'name', desc: false }]}
        onSortingChange={onSortingChange}
      />,
    );
    expect(screen.getByRole('columnheader')).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(screen.getByRole('button', { name: /name/i }));
    const updater = onSortingChange.mock.calls[0]?.[0] as (s: unknown) => unknown;
    expect(updater([{ id: 'name', desc: false }])).toEqual([{ id: 'name', desc: true }]);
  });

  it('activates clickable rows by a row click and by their hidden open button', () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={[{ id: '1', name: 'Payment API' }]}
        onRowClick={onRowClick}
        getRowLabel={(r) => `Open ${r.name}`}
      />,
    );
    fireEvent.click(screen.getByText('Payment API'));
    // Keyboard users Tab to this button; Enter or Space clicks it, and the click bubbles once.
    fireEvent.click(screen.getByRole('button', { name: 'Open Payment API' }));
    expect(onRowClick).toHaveBeenCalledTimes(2);
    // The row keeps its table semantics.
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });

  it('sort param conversion round-trips', () => {
    expect(sortParamToSorting('-uptime24h')).toEqual([{ id: 'uptime24h', desc: true }]);
    expect(sortingToSortParam([{ id: 'name', desc: false }])).toBe('name');
    expect(sortParamToSorting(null)).toEqual([]);
  });
});

describe('DataTablePagination', () => {
  it('shows the range and pages', () => {
    const onPageChange = vi.fn();
    render(
      <DataTablePagination
        meta={{ page: 2, limit: 20, total: 57, totalPages: 3 }}
        onPageChange={onPageChange}
      />,
    );
    expect(screen.getByText('Showing 21–40 of 57')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(onPageChange.mock.calls).toEqual([[3], [1]]);
  });

  it('disables buttons at the edges', () => {
    render(
      <DataTablePagination
        meta={{ page: 1, limit: 20, total: 5, totalPages: 1 }}
        onPageChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });
});
