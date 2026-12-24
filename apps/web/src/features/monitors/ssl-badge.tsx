'use client';

import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatDateTime } from '@/lib/date';
import { cn } from '@/lib/utils';

const DAY_MS = 86_400_000;

/** Whole days left, rounded down (same rule as the API's SSL alerts); negative once expired. */
export const sslDaysLeft = (expiresAt: string, now: number) =>
  Math.floor((Date.parse(expiresAt) - now) / DAY_MS);

type Tone = 'ok' | 'warn' | 'bad' | 'unknown';

export function sslBadgeState(
  expiresAt: string | null,
  now: number,
): { tone: Tone; label: string } {
  if (!expiresAt) return { tone: 'unknown', label: 'SSL not checked yet' };
  const days = sslDaysLeft(expiresAt, now);
  if (days < 0) return { tone: 'bad', label: 'SSL expired' };
  const left = days === 0 ? 'expires today' : `${days} ${days === 1 ? 'day' : 'days'} left`;
  if (days < 7) return { tone: 'bad', label: `SSL ${left}` };
  if (days < 14) return { tone: 'warn', label: `SSL ${left}` };
  return { tone: 'ok', label: `SSL ${left}` };
}

const TONE_CLASS: Record<Tone, string> = {
  ok: '',
  warn: 'border-status-pending/40 bg-status-pending/10 text-status-pending',
  bad: 'border-status-down/40 bg-status-down/10 text-status-down',
  unknown: 'text-muted-foreground',
};

/**
 * Certificate expiry chip for https monitors (spec §14 Phase 6): amber under 14 days, red
 * under 7 or expired. The scan runs every 6 hours and right after create or a URL change.
 */
export function SslBadge({
  url,
  expiresAt,
  now = Date.now(),
}: {
  url: string;
  expiresAt: string | null;
  now?: number;
}) {
  if (!url.toLowerCase().startsWith('https://')) return null;
  const { tone, label } = sslBadgeState(expiresAt, now);
  const Icon = tone === 'unknown' ? ShieldQuestion : tone === 'ok' ? ShieldCheck : ShieldAlert;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className={cn('gap-1', TONE_CLASS[tone])} tabIndex={0}>
          <Icon aria-hidden />
          {label}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>
        {expiresAt
          ? `Certificate ${tone === 'bad' && sslDaysLeft(expiresAt, now) < 0 ? 'expired' : 'expires'} ${formatDateTime(expiresAt)}`
          : 'The certificate is read every 6 hours'}
      </TooltipContent>
    </Tooltip>
  );
}
