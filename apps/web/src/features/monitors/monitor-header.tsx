'use client';

import { type MonitorDto, MonitorStatus } from '@pulsewatch/shared';
import { Check, Copy, Loader2, Pause, Pencil, Play, RefreshCw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatInterval } from '@/lib/format';
import { useCheckNow, useTogglePause } from './hooks';
import { MonitorDeleteDialog } from './monitor-actions';
import { SslBadge } from './ssl-badge';

const CHECK_NOW_TIMEOUT_MS = 15_000;

function CopyUrlButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={copied ? 'URL copied' : 'Copy URL'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast.error('Could not copy the URL');
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  );
}

/**
 * Name, status, URL, chips and actions. "Check now" spins until a newer check shows up or
 * 15 s pass: the `monitor.checked` live event patches lastCheckedAt (the parent polls instead
 * while the stream is down).
 */
export function MonitorHeader({
  monitor,
  onCheckWait,
}: {
  monitor: MonitorDto;
  /** Called with true while waiting for a check result (the parent polls). */
  onCheckWait?: (waiting: boolean) => void;
}) {
  const router = useRouter();
  const checkNow = useCheckNow();
  const togglePause = useTogglePause();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [waitingSince, setWaitingSince] = useState<string | null | undefined>(undefined);
  const waiting = waitingSince !== undefined;
  const paused = monitor.status === MonitorStatus.PAUSED;

  useEffect(() => {
    onCheckWait?.(waiting);
  }, [waiting, onCheckWait]);

  useEffect(() => {
    if (!waiting) return;
    if (monitor.lastCheckedAt !== waitingSince) {
      setWaitingSince(undefined);
      return;
    }
    const timer = setTimeout(() => setWaitingSince(undefined), CHECK_NOW_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [waiting, waitingSince, monitor.lastCheckedAt]);

  return (
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{monitor.name}</h1>
          <StatusBadge status={monitor.status} />
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <a
            href={monitor.url}
            target="_blank"
            rel="noopener noreferrer"
            className="truncate font-mono text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            {monitor.url}
          </a>
          <CopyUrlButton url={monitor.url} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline" className="font-mono">
            {monitor.method}
          </Badge>
          <Badge variant="outline">Every {formatInterval(monitor.intervalSeconds)}</Badge>
          <Badge variant="outline">Expects {monitor.expectedStatus}</Badge>
          <SslBadge url={monitor.url} expiresAt={monitor.sslExpiresAt} />
          {!monitor.alertsEnabled && <Badge variant="secondary">Alerts off</Badge>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={paused || waiting || checkNow.isPending}
          onClick={() => {
            setWaitingSince(monitor.lastCheckedAt);
            checkNow.mutate(monitor, { onError: () => setWaitingSince(undefined) });
          }}
        >
          {waiting ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {waiting ? 'Checking…' : 'Check now'}
        </Button>
        <Button
          variant="outline"
          disabled={togglePause.isPending}
          onClick={() => togglePause.mutate({ monitor })}
        >
          {paused ? <Play /> : <Pause />}
          {paused ? 'Resume' : 'Pause'}
        </Button>
        <Button variant="outline" asChild>
          <Link href={`/monitors/${monitor.id}/edit`}>
            <Pencil /> Edit
          </Link>
        </Button>
        <Button
          variant="outline"
          className="text-destructive hover:text-destructive"
          onClick={() => setDeleteOpen(true)}
        >
          <Trash2 /> Delete
        </Button>
      </div>

      <MonitorDeleteDialog
        monitor={monitor}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={() => router.push('/monitors')}
      />
    </div>
  );
}
