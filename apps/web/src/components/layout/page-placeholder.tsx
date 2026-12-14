import type { ReactNode } from 'react';

/** Temporary body for page shells. Replaced by real content in Phase 1 part 3 and later phases. */
export function PagePlaceholder({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-64 items-center justify-center rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}
