'use client';

import { type MonitorDto, MonitorStatus } from '@pulsewatch/shared';
import { MoreHorizontal, Pause, Pencil, Play, RefreshCw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCheckNow, useDeleteMonitor, useTogglePause } from './hooks';

export function MonitorDeleteDialog({
  monitor,
  open,
  onOpenChange,
  onDeleted,
}: {
  monitor: MonitorDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const remove = useDeleteMonitor();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${monitor.name}?`}
      description="This stops all checks and permanently deletes the monitor and its history."
      confirmLabel="Delete monitor"
      destructive
      onConfirm={() => {
        // Optimistic: the row disappears immediately; a failure restores it with a toast.
        onOpenChange(false);
        remove.mutate(monitor, { onSuccess: () => onDeleted?.() });
      }}
    />
  );
}

/** Row actions dropdown. Clicks inside never reach the row's navigate handler. */
export function MonitorActionsMenu({ monitor }: { monitor: MonitorDto }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const togglePause = useTogglePause();
  const checkNow = useCheckNow();
  const paused = monitor.status === MonitorStatus.PAUSED;

  return (
    // Event boundary only: stops row navigation when using the menu.
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${monitor.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem disabled={paused} onSelect={() => checkNow.mutate(monitor)}>
            <RefreshCw /> Check now
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => togglePause.mutate({ monitor })}>
            {paused ? <Play /> : <Pause />} {paused ? 'Resume' : 'Pause'}
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/monitors/${monitor.id}/edit`}>
              <Pencil /> Edit
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmOpen(true)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MonitorDeleteDialog monitor={monitor} open={confirmOpen} onOpenChange={setConfirmOpen} />
    </div>
  );
}
