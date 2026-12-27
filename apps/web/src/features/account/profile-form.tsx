'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { updateProfileSchema, type UpdateProfileInput } from '@pulsewatch/shared';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { applyApiFieldErrors, errorMessage } from '@/lib/form-errors';

export interface ProfileFormProps {
  name: string;
  email: string;
  /** Saves the profile. Throw an `ApiError` to show server field errors or a message. */
  onSubmit: (values: UpdateProfileInput) => Promise<void>;
}

/** Name (editable) and email (read only). Knows nothing about the API: the caller saves. */
export function ProfileForm({ name, email, onSubmit }: ProfileFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { name },
  });

  // Follow the saved name (e.g. after a refetch), without wiping an edit in progress.
  useEffect(() => {
    form.reset({ name });
  }, [name, form]);

  const submit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await onSubmit(values);
      form.reset(values);
    } catch (err) {
      if (!applyApiFieldErrors(err, form.setError, ['name'])) setServerError(errorMessage(err));
    }
  });

  const { isSubmitting, isDirty } = form.formState;

  return (
    <Form {...form}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {serverError && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Name</FormLabel>
              <FormControl>
                <Input autoComplete="name" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="space-y-2">
          <Label htmlFor="profile-email">Email</Label>
          <Input
            id="profile-email"
            type="email"
            value={email}
            readOnly
            disabled
            aria-describedby="profile-email-hint"
          />
          <p id="profile-email-hint" className="text-sm text-muted-foreground">
            Email changes aren’t supported yet.
          </p>
        </div>
        <Button type="submit" className="w-full sm:w-auto" disabled={isSubmitting || !isDirty}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
          Save profile
        </Button>
      </form>
    </Form>
  );
}
