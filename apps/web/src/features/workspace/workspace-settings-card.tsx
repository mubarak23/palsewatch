'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ErrorState } from '@/components/feedback/error-state';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useMe } from '@/features/auth/hooks';
import { applyApiFieldErrors, errorMessage } from '@/lib/form-errors';
import { useUpdateWorkspace } from './hooks';

const nameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Workspace name is required')
    .max(100, 'Workspace name must be at most 100 characters'),
});
type NameValues = z.infer<typeof nameSchema>;

/** Spec §10.4 settings: workspace name, public status page switch, read-only slug + link. */
export function WorkspaceSettingsCard() {
  const me = useMe();
  const update = useUpdateWorkspace();
  const toggle = useUpdateWorkspace();
  const [copied, setCopied] = useState(false);
  const workspace = me.data?.workspace;

  const form = useForm<NameValues>({
    resolver: zodResolver(nameSchema),
    defaultValues: { name: workspace?.name ?? '' },
  });
  // Only when the saved name changes, so toggling the status page keeps an unsaved edit.
  const savedName = workspace?.name;
  useEffect(() => {
    if (savedName !== undefined) form.reset({ name: savedName });
  }, [savedName, form]);

  if (me.isPending) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Workspace</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-2/3" />
        </CardContent>
      </Card>
    );
  }
  if (!workspace) {
    return <ErrorState onRetry={() => void me.refetch()} />;
  }

  const statusPath = `/status/${workspace.slug}`;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await update.mutateAsync({ name: values.name });
      toast.success('Workspace saved');
    } catch (err) {
      if (!applyApiFieldErrors(err, form.setError, ['name'])) toast.error(errorMessage(err));
    }
  });

  const onToggle = async (enabled: boolean) => {
    try {
      await toggle.mutateAsync({ statusPageEnabled: enabled });
      toast.success(enabled ? 'Status page is public' : 'Status page turned off');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${statusPath}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy the link');
    }
  };

  // While the switch request is in flight, show the requested state.
  const enabled = toggle.isPending
    ? (toggle.variables?.statusPageEnabled ?? workspace.statusPageEnabled)
    : workspace.statusPageEnabled;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Workspace</CardTitle>
        <CardDescription>Name and public status page.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <Form {...form}>
          <form
            onSubmit={onSubmit}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            noValidate
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem className="flex-1">
                  <FormLabel>Workspace name</FormLabel>
                  <FormControl>
                    <Input autoComplete="organization" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" disabled={update.isPending || !form.formState.isDirty}>
              {update.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save
            </Button>
          </form>
        </Form>

        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="status-page-enabled">Public status page</Label>
            <p className="text-sm text-muted-foreground">
              Anyone with the link can see monitor names, status, uptime and incidents. URLs and
              settings are never shown.
            </p>
          </div>
          <Switch
            id="status-page-enabled"
            checked={enabled}
            disabled={toggle.isPending}
            onCheckedChange={(v) => void onToggle(v)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="status-page-slug">Status page address</Label>
          <div className="flex gap-2">
            <Input
              id="status-page-slug"
              readOnly
              value={statusPath}
              className="font-mono text-sm"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => void onCopy()}
              aria-label={copied ? 'Link copied' : 'Copy status page link'}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            </Button>
            <Button asChild variant="outline" size="icon">
              <a
                href={statusPath}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open status page (opens in a new tab)"
              >
                <ExternalLink aria-hidden />
              </a>
            </Button>
          </div>
          {!enabled && (
            <p className="text-sm text-muted-foreground">
              The status page is off, so this link shows “not found”.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
