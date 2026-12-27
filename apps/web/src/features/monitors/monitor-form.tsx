'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  MONITOR_LIMITS,
  MONITOR_METHODS,
  methodHasBody,
  type MonitorDto,
} from '@pulsewatch/shared';
import { AlertCircle, ChevronDown, Loader2, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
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
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api-client';
import { errorMessage } from '@/lib/form-errors';
import { cn } from '@/lib/utils';
import { useCreateMonitor, useUpdateMonitor } from './hooks';
import {
  API_TO_FORM_FIELD,
  EMPTY_MONITOR_FORM,
  INTERVAL_OPTIONS,
  type MonitorFormValues,
  monitorFormSchema,
  monitorToFormValues,
  toMonitorPayload,
} from './monitor-form-schema';

export const BLOCKED_URL_MESSAGE = 'This URL points to a private or disallowed address.';

/** Create (no `monitor`) or edit (with `monitor`). */
export function MonitorForm({ monitor }: { monitor?: MonitorDto }) {
  const router = useRouter();
  const isEdit = !!monitor;
  const create = useCreateMonitor();
  const update = useUpdateMonitor(monitor?.id ?? '');
  const mutation = isEdit ? update : create;
  const [formError, setFormError] = useState<string | null>(null);

  const initial = monitor ? monitorToFormValues(monitor) : EMPTY_MONITOR_FORM;
  const [advancedOpen, setAdvancedOpen] = useState(
    !!initial.expectedBodyContains || initial.headers.length > 0,
  );

  const form = useForm<MonitorFormValues>({
    resolver: zodResolver(monitorFormSchema),
    defaultValues: initial,
  });
  const headers = useFieldArray({ control: form.control, name: 'headers' });
  const sendsBody = methodHasBody(form.watch('method'));

  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 422) {
      form.setError('url', { type: 'server', message: BLOCKED_URL_MESSAGE }, { shouldFocus: true });
      return;
    }
    if (err instanceof ApiError && err.details.length > 0) {
      let focused = false;
      for (const d of err.details) {
        const field = API_TO_FORM_FIELD[d.field.split('.')[0] ?? ''];
        if (!field) continue;
        if (field === 'headers') setAdvancedOpen(true);
        form.setError(field, { type: 'server', message: d.message }, { shouldFocus: !focused });
        focused = true;
      }
      if (focused) return;
    }
    setFormError(errorMessage(err));
  };

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    mutation.mutate(toMonitorPayload(values), {
      onSuccess: (saved) => {
        toast.success(isEdit ? 'Monitor updated' : `${saved.name} is now being monitored`);
        router.push(`/monitors/${saved.id}`);
      },
      onError: handleError,
    });
  });

  const headerErrors = form.formState.errors.headers;

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="max-w-3xl space-y-6" noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Endpoint</CardTitle>
            <CardDescription>What to check, and how often.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-6">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem className="sm:col-span-6">
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="Payment API" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="method"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>Method</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {MONITOR_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="url"
              render={({ field }) => (
                <FormItem className="sm:col-span-4">
                  <FormLabel>URL</FormLabel>
                  <FormControl>
                    <Input
                      type="url"
                      inputMode="url"
                      placeholder="https://api.example.com/health"
                      className="font-mono text-sm"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {sendsBody && (
              <FormField
                control={form.control}
                name="requestBody"
                render={({ field }) => (
                  <FormItem className="sm:col-span-6">
                    <FormLabel>Request body</FormLabel>
                    <FormControl>
                      <Textarea
                        rows={5}
                        spellCheck={false}
                        placeholder={'{"ping": true}'}
                        className="font-mono text-sm"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      Sent with every check, so use an endpoint that is safe to call repeatedly.
                      JSON bodies are sent as <code>application/json</code>, anything else as plain
                      text, unless you set a <code>Content-Type</code> header below.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="intervalSeconds"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>Check interval</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {INTERVAL_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="timeoutSeconds"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>Timeout (seconds)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={MONITOR_LIMITS.timeoutMinMs / 1000}
                      max={MONITOR_LIMITS.timeoutMaxMs / 1000}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="expectedStatus"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>Expected status</FormLabel>
                  <FormControl>
                    <Input type="number" inputMode="numeric" min={100} max={599} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Notifications &amp; visibility</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField
              control={form.control}
              name="alertsEnabled"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between gap-4 rounded-lg border p-4">
                  <div className="space-y-0.5">
                    <FormLabel>Alert on failure</FormLabel>
                    <FormDescription>
                      Notify your alert channels when this monitor goes down.
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="showOnStatusPage"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between gap-4 rounded-lg border p-4">
                  <div className="space-y-0.5">
                    <FormLabel>Show on status page</FormLabel>
                    <FormDescription>List this monitor on your public status page.</FormDescription>
                  </div>
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />
          </CardContent>
        </Card>

        <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <Card>
            <CardHeader>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="ghost" className="-mx-3 w-fit justify-start gap-2">
                  <ChevronDown
                    className={cn('transition-transform', advancedOpen ? 'rotate-0' : '-rotate-90')}
                  />
                  Advanced
                </Button>
              </CollapsibleTrigger>
              <CardDescription>Request headers and response body checks.</CardDescription>
            </CardHeader>
            <CollapsibleContent>
              <CardContent className="space-y-6">
                <fieldset className="space-y-3">
                  <legend className="text-sm font-medium">Request headers</legend>
                  {headers.fields.length === 0 && (
                    <p className="text-sm text-muted-foreground">No custom headers.</p>
                  )}
                  {headers.fields.map((row, i) => (
                    <div key={row.id} className="flex items-start gap-2">
                      <FormField
                        control={form.control}
                        name={`headers.${i}.key`}
                        render={({ field }) => (
                          <FormItem className="flex-1">
                            <FormLabel className="sr-only">Header {i + 1} name</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="Authorization"
                                className="font-mono text-sm"
                                {...field}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`headers.${i}.value`}
                        render={({ field }) => (
                          <FormItem className="flex-1">
                            <FormLabel className="sr-only">Header {i + 1} value</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="Bearer …"
                                className="font-mono text-sm"
                                {...field}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => headers.remove(i)}
                        aria-label={`Remove header ${i + 1}`}
                      >
                        <X />
                      </Button>
                    </div>
                  ))}
                  {headerErrors?.root?.message && (
                    <p className="text-sm text-destructive">{headerErrors.root.message}</p>
                  )}
                  {headerErrors?.message && (
                    <p className="text-sm text-destructive">{headerErrors.message}</p>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => headers.append({ key: '', value: '' })}
                    disabled={headers.fields.length >= MONITOR_LIMITS.maxHeaders}
                  >
                    <Plus /> Add header
                  </Button>
                  {headers.fields.length >= MONITOR_LIMITS.maxHeaders && (
                    <p className="text-xs text-muted-foreground">
                      Maximum of {MONITOR_LIMITS.maxHeaders} headers.
                    </p>
                  )}
                </fieldset>

                <FormField
                  control={form.control}
                  name="expectedBodyContains"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Expected body contains</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={'"status":"ok"'}
                          className="font-mono text-sm"
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>
                        The check fails if the response body does not contain this text.
                        Case-sensitive; spaces and quote marks are ignored, so{' '}
                        <code>success:true</code> matches <code>{'{"success": true}'}</code>.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {formError && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" asChild>
            <Link href={monitor ? `/monitors/${monitor.id}` : '/monitors'}>Cancel</Link>
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <Loader2 className="animate-spin" />}
            {isEdit ? 'Save changes' : 'Create monitor'}
          </Button>
        </div>
      </form>
    </Form>
  );
}
