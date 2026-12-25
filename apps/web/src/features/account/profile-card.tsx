'use client';

import { ErrorState } from '@/components/feedback/error-state';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/auth/hooks';
import { notWired } from './not-wired';
import { ProfileForm } from './profile-form';

/*
 * TODO(wire): connect this card to PATCH /api/auth/me/profile.
 *
 * Pseudocode:
 *
 *   // 1. features/auth/api.ts: add to authApi
 *   updateProfile: (body: UpdateProfileInput) =>
 *       apiFetch<UserDto>('/auth/me/profile', { method: 'PATCH', body })
 *
 *   // 2. features/auth/hooks.ts: add a mutation that refreshes the cached session
 *   export function useUpdateProfile() {
 *       queryClient = useQueryClient()
 *       return useMutation({
 *           mutationFn: authApi.updateProfile,
 *           onSuccess: (user) =>
 *               // update in place so the header/user menu shows the new name at once
 *               queryClient.setQueryData<AuthResponse>(qk.me, (old) => old && { ...old, user }),
 *       })
 *   }
 *
 *   // 3. here: replace `notWired(...)` with
 *   update = useUpdateProfile()
 *   onSubmit = async (values) => {
 *       await update.mutateAsync(values)   // throws ApiError -> ProfileForm shows it
 *       toast.success('Profile saved')
 *   }
 *
 *   // 4. mocks/handlers/auth.ts: add an MSW handler for PATCH /auth/me/profile
 *   //    (parse with updateProfileSchema, update db.current.user.name, return the user)
 *   //    and a card test like workspace-settings.test.tsx.
 */
const saveProfile = notWired(
  'Saving the profile isn’t connected yet (see TODO(wire) in profile-card.tsx).',
);

/** Spec §10.4 settings: profile. */
export function ProfileCard() {
  const me = useMe();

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
