'use client';

import { Loader2, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useLogout } from '@/features/auth/hooks';

/** Spec §10.4 settings: danger zone. Logout only; account deletion is out of scope. */
export function DangerZoneCard() {
  const logout = useLogout();

  return (
    <Card className="border-destructive/50">
      <CardHeader>
        <CardTitle className="text-destructive">Danger zone</CardTitle>
        <CardDescription>Actions that end your session.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-sm font-medium">Log out</p>
          <p className="text-sm text-muted-foreground">
            Sign out of PulseWatch on this device. Your monitors keep running.
          </p>
        </div>
        <Button
          variant="destructive"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
          className="shrink-0"
        >
          {logout.isPending ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <LogOut aria-hidden />
          )}
          Log out
        </Button>
      </CardContent>
    </Card>
  );
}
