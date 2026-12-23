import { cn } from '@/lib/utils';

/**
 * Live-updates connection dot for the topbar: green when the SSE stream is connected,
 * gray while reconnecting. Driven by `useEventStream` in the app shell.
 */
export function LiveIndicator({ connected }: { connected: boolean }) {
  const label = connected ? 'Live' : 'Reconnecting';
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs text-muted-foreground"
    >
      <span className="relative flex size-2">
        {connected && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-status-up opacity-60" />
        )}
        <span
          className={cn(
            'relative inline-flex size-2 rounded-full',
            connected ? 'bg-status-up' : 'bg-status-paused',
          )}
        />
      </span>
      <span className="hidden sm:inline">{label}</span>
      <span className="sr-only sm:hidden">{label}</span>
    </div>
  );
}
