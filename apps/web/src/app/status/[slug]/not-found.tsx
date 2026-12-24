import { Activity } from 'lucide-react';

/** Unknown slug or a disabled status page. Says nothing about which one it is. */
export default function StatusPageNotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Activity className="size-5" aria-hidden />
      </span>
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold">Status page not found</h1>
      <p className="max-w-sm text-muted-foreground">
        This status page does not exist or is not public. Check the link and try again.
      </p>
    </main>
  );
}
