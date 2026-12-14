'use client';

import type { ReactNode } from 'react';
import { ErrorState } from '@/components/feedback/error-state';
import { StatusBadge } from '@/components/feedback/status-badge';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/date';
import { formatMs } from '@/lib/format';
import { useMonitorCheck } from './hooks';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-muted-foreground uppercase">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

/** Diagnostics for one check: error, resolved IP, redirects, headers, body snippet. */
export function CheckDetailSheet({
  monitorId,
  checkId,
  onClose,
}: {
  monitorId: string;
  checkId: string | null;
  onClose: () => void;
}) {
  const check = useMonitorCheck(monitorId, checkId);
  const c = check.data;
  const d = c?.diagnostics;

  return (
    <Sheet open={!!checkId} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Check details</SheetTitle>
          <SheetDescription>{c ? formatDateTime(c.checkedAt) : 'Loading…'}</SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-6">
          {check.isError ? (
            <ErrorState compact onRetry={() => void check.refetch()} />
          ) : !c ? (
            <div className="space-y-3">
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : (
            <dl className="space-y-5">
              <div className="grid grid-cols-3 gap-4">
                <Field label="Result">
                  <StatusBadge status={c.result} />
                </Field>
                <Field label="HTTP">{c.httpStatus ?? '—'}</Field>
                <Field label="Latency">{formatMs(c.responseTimeMs)}</Field>
              </div>
              {c.errorType && <Field label="Error type">{c.errorType}</Field>}
              {c.errorMessage && <Field label="Message">{c.errorMessage}</Field>}
              {d?.resolvedIp && (
                <Field label="Resolved IP">
                  <span className="font-mono">{d.resolvedIp}</span>
                </Field>
              )}
              {d && (
                <Field label="Redirect chain">
                  {d.redirectChain.length === 0 ? (
                    <span className="text-muted-foreground">No redirects</span>
                  ) : (
                    <ol className="list-decimal space-y-1 pl-5 font-mono text-xs">
                      {d.redirectChain.map((u, i) => (
                        <li key={`${i}-${u}`}>{u}</li>
                      ))}
                    </ol>
                  )}
                </Field>
              )}
              {d?.responseHeaders && Object.keys(d.responseHeaders).length > 0 && (
                <Field label="Response headers">
                  <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
                    {Object.entries(d.responseHeaders)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join('\n')}
                  </pre>
                </Field>
              )}
              {d?.bodySnippet && (
                <Field label="Body snippet">
                  <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
                    {d.bodySnippet}
                  </pre>
                </Field>
              )}
              {!d && c.result === 'SUCCESS' && (
                <p className="text-sm text-muted-foreground">
                  Diagnostics are recorded for failed checks only.
                </p>
              )}
            </dl>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
