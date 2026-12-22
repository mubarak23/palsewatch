'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  type AlertChannelDto,
  AlertChannelType,
  AlertEvent,
  type CreateAlertChannelInput,
  createAlertChannelSchema,
} from '@pulsewatch/shared';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api-client';
import { applyApiFieldErrors, errorMessage } from '@/lib/form-errors';
import { EVENT_LABELS } from './format';
import { useCreateChannel, useUpdateChannel } from './hooks';

type FormValues = CreateAlertChannelInput;

const ALL_EVENTS = Object.values(AlertEvent);
const FIELDS = ['name', 'destination', 'events'] as const;

const emptyValues = (): FormValues => ({
  type: AlertChannelType.EMAIL,
  name: '',
  destination: '',
  events: [...ALL_EVENTS],
  enabled: true,
});

const channelValues = (c: AlertChannelDto): FormValues =>
  ({
    type: c.type,
    name: c.name,
    destination: c.destination,
    events: c.events,
    enabled: c.enabled,
  }) as FormValues;

/**
 * Add (no `channel`) or edit a channel. Choosing the type switches the destination's
 * validation (email vs https URL); the type can't change after creation.
 */
export function ChannelFormDialog({
  open,
  onOpenChange,
  channel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channel?: AlertChannelDto;
}) {
  const isEdit = !!channel;
  const create = useCreateChannel();
  const update = useUpdateChannel(channel?.id ?? '');
  const mutation = isEdit ? update : create;
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(createAlertChannelSchema),
    defaultValues: channel ? channelValues(channel) : emptyValues(),
  });
  const type = form.watch('type');

  useEffect(() => {
    if (open) {
      form.reset(channel ? channelValues(channel) : emptyValues());
      setFormError(null);
    }
  }, [open, channel, form]);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (isEdit) {
        const { type: _type, ...rest } = values;
        await update.mutateAsync(rest);
      } else {
        await create.mutateAsync(values);
      }
      toast.success(isEdit ? 'Channel updated' : 'Channel added', { description: values.name });
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        form.setError(
          'destination',
          { type: 'server', message: err.message },
          { shouldFocus: true },
        );
        return;
      }
      if (applyApiFieldErrors(err, form.setError, FIELDS)) return;
      setFormError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Edit ${channel.name}` : 'Add alert channel'}</DialogTitle>
          <DialogDescription>
            Get notified by email or webhook when a monitor goes down or recovers.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            {formError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}

            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Type</FormLabel>
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      form.clearErrors('destination');
                    }}
                    disabled={isEdit}
                  >
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value={AlertChannelType.EMAIL}>Email</SelectItem>
                      <SelectItem value={AlertChannelType.WEBHOOK}>Webhook</SelectItem>
                    </SelectContent>
                  </Select>
                  {isEdit && <FormDescription>The type can't be changed.</FormDescription>}
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="On-call team" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="destination"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {type === AlertChannelType.EMAIL ? 'Email address' : 'Webhook URL'}
                  </FormLabel>
                  <FormControl>
                    <Input
                      type={type === AlertChannelType.EMAIL ? 'email' : 'url'}
                      placeholder={
                        type === AlertChannelType.EMAIL
                          ? 'oncall@example.com'
                          : 'https://hooks.example.com/pulsewatch'
                      }
                      className="font-mono text-sm"
                      autoComplete="off"
                      {...field}
                    />
                  </FormControl>
                  {type === AlertChannelType.WEBHOOK && (
                    <FormDescription>
                      HTTPS only. Requests are signed with <code>X-PulseWatch-Signature</code>.
                    </FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="events"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Events</FormLabel>
                  <div className="space-y-2" role="group" aria-label="Events">
                    {ALL_EVENTS.map((event) => {
                      const checked = field.value?.includes(event) ?? false;
                      return (
                        <label key={event} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(on) =>
                              field.onChange(
                                on
                                  ? ALL_EVENTS.filter(
                                      (e) => e === event || field.value?.includes(e),
                                    )
                                  : (field.value ?? []).filter((e) => e !== event),
                              )
                            }
                          />
                          {EVENT_LABELS[event]}
                        </label>
                      );
                    })}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="enabled"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between rounded-md border p-3">
                  <FormLabel className="m-0">Enabled</FormLabel>
                  <FormControl>
                    <Switch checked={field.value ?? true} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending && <Loader2 className="animate-spin" />}
                {isEdit ? 'Save changes' : 'Add channel'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
