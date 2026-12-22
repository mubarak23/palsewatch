'use client';

import { type AlertChannelDto, AlertChannelType } from '@pulsewatch/shared';
import { History, Loader2, Mail, Pencil, Send, Trash2, Webhook } from 'lucide-react';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { formatDateTime } from '@/lib/date';
import { formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EVENT_LABELS, maskDestination } from './format';
import { useTestChannel, useToggleChannel } from './hooks';

export function ChannelCard({
  channel,
  onEdit,
  onDelete,
  onHistory,
}: {
  channel: AlertChannelDto;
  onEdit: () => void;
  onDelete: () => void;
  onHistory: () => void;
}) {
  const toggle = useToggleChannel();
  const test = useTestChannel();
  const Icon = channel.type === AlertChannelType.EMAIL ? Mail : Webhook;
  const typeLabel = channel.type === AlertChannelType.EMAIL ? 'Email' : 'Webhook';

  return (
    <Card className={cn('flex flex-col', !channel.enabled && 'opacity-70')}>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="flex min-w-0 items-start gap-3">
          <span className="rounded-md bg-muted p-2" aria-hidden>
            <Icon className="size-4" />
          </span>
          <div className="min-w-0">
            <CardTitle className="text-base">
              <h3 className="truncate">{channel.name}</h3>
            </CardTitle>
            <p className="truncate font-mono text-xs text-muted-foreground" title={typeLabel}>
              <span className="sr-only">{typeLabel}: </span>
              {maskDestination(channel)}
            </p>
          </div>
        </div>
        <Switch
          checked={channel.enabled}
          onCheckedChange={(enabled) => toggle.mutate({ channel, enabled })}
          aria-label={`${channel.enabled ? 'Disable' : 'Enable'} ${channel.name}`}
        />
      </CardHeader>

      <CardContent className="flex-1 space-y-3">
        <div className="flex flex-wrap gap-1.5" aria-label="Events">
          {channel.events.map((e) => (
            <Badge key={e} variant="secondary">
              {EVENT_LABELS[e]}
            </Badge>
          ))}
        </div>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          Last delivery:{' '}
          {channel.lastDeliveryStatus && channel.lastDeliveryAt ? (
            <>
              <StatusBadge status={channel.lastDeliveryStatus} />
              <time
                dateTime={channel.lastDeliveryAt}
                title={formatDateTime(channel.lastDeliveryAt)}
              >
                {formatRelative(channel.lastDeliveryAt)}
              </time>
            </>
          ) : (
            'never'
          )}
        </p>
      </CardContent>

      <CardFooter className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => test.mutate(channel)}
          disabled={test.isPending}
        >
          {test.isPending ? <Loader2 className="animate-spin" /> : <Send />} Test
        </Button>
        <Button size="sm" variant="ghost" onClick={onHistory}>
          <History /> History
        </Button>
        <Button size="sm" variant="ghost" onClick={onEdit} aria-label={`Edit ${channel.name}`}>
          <Pencil /> Edit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-status-down hover:text-status-down"
          onClick={onDelete}
          aria-label={`Delete ${channel.name}`}
        >
          <Trash2 /> Delete
        </Button>
      </CardFooter>
    </Card>
  );
}
