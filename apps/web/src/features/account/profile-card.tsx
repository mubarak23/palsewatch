'use client';

import type { UpdateProfileInput } from '@pulsewatch/shared';
import { toast } from 'sonner';
import { ErrorState } from '@/components/feedback/error-state';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/auth/hooks';
import { useUpdateProfile } from './hooks';
import { ProfileForm } from './profile-form';

/** Spec §10.4 settings: profile. */
export function ProfileCard() {
  const me = useMe();
  const update = useUpdateProfile();

  // Errors are rethrown so ProfileForm can show them (field errors under the input).
  const saveProfile = async (values: UpdateProfileInput) => {
    await update.mutateAsync(values);
    toast.success('Profile saved');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>Your name as shown in PulseWatch.</CardDescription>
      </CardHeader>
      <CardContent>
        {me.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-1/3" />
          </div>
        ) : me.data ? (
          <ProfileForm name={me.data.user.name} email={me.data.user.email} onSubmit={saveProfile} />
        ) : (
          <ErrorState onRetry={() => void me.refetch()} />
        )}
      </CardContent>
    </Card>
  );
}
