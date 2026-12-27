'use client';

import { type AlertChannelDto, MAX_ALERT_CHANNELS_PER_WORKSPACE } from '@pulsewatch/shared';
import { BellRing, Plus } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { EmptyState } from '@/components/feedback/empty-state';
import { ErrorState } from '@/components/feedback/error-state';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ChannelCard } from './channel-card';
import { ChannelFormDialog } from './channel-form-dialog';
import { DeliveryHistorySheet } from './delivery-history-sheet';
import { useChannels, useDeleteChannel } from './hooks';

export function AlertsView() {
  const channels = useChannels();
  const remove = useDeleteChannel();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AlertChannelDto | undefined>();
  const [deleting, setDeleting] = useState<AlertChannelDto | null>(null);
  const [history, setHistory] = useState<AlertChannelDto | null>(null);

  const list = channels.data ?? [];
  const atLimit = list.length >= MAX_ALERT_CHANNELS_PER_WORKSPACE;
  const openForm = (channel?: AlertChannelDto) => {
    setEditing(channel);
    setFormOpen(true);
  };

  const addButton = (
    <Button
      onClick={() => openForm()}
      disabled={atLimit}
      title={atLimit ? `At most ${MAX_ALERT_CHANNELS_PER_WORKSPACE} channels` : undefined}
    >
      <Plus /> Add channel
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Alerts"
        description="Email and webhook channels notified when monitors go down or recover."
        actions={list.length > 0 ? addButton : undefined}
      />

      {channels.isError && !channels.data ? (
        <ErrorState
          message="Could not load alert channels."
          onRetry={() => void channels.refetch()}
          retrying={channels.isFetching}
        />
      ) : !channels.data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-48 w-full" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={BellRing}
          title="No alert channels yet"
          description="Add an email address or webhook to hear about outages as they happen."
          action={addButton}
          className="py-16"
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => (
            <ChannelCard
              key={c.id}
              channel={c}
              onEdit={() => openForm(c)}
              onDelete={() => setDeleting(c)}
              onHistory={() => setHistory(c)}
            />
          ))}
        </div>
      )}

      <ChannelFormDialog open={formOpen} onOpenChange={setFormOpen} channel={editing} />
      <DeliveryHistorySheet channel={history} onClose={() => setHistory(null)} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'channel'}?`}
        description="It stops receiving alerts and its delivery history is deleted."
        confirmLabel="Delete channel"
        destructive
        onConfirm={() => {
          if (deleting) remove.mutate(deleting);
          setDeleting(null);
        }}
      />
    </>
  );
}
