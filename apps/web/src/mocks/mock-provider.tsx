'use client';

import { type ReactNode, useEffect, useState } from 'react';

const MOCKING_ENABLED = process.env.NEXT_PUBLIC_API_MOCKING === 'enabled';

let starting: Promise<unknown> | null = null;

/** Starts the MSW service worker once (safe under React strict-mode double effects). */
function startWorker(): Promise<unknown> {
  starting ??= import('./browser').then(({ worker }) =>
    worker.start({ onUnhandledRequest: 'bypass', quiet: true }),
  );
  return starting;
}

/**
 * When NEXT_PUBLIC_API_MOCKING=enabled, holds rendering until the MSW worker is active so
 * the first queries are intercepted. Otherwise renders children immediately.
 */
export function MockProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!MOCKING_ENABLED);

  useEffect(() => {
    if (!MOCKING_ENABLED) return;
    let cancelled = false;
    startWorker()
      .catch((err: unknown) => console.error('[msw] failed to start', err))
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return ready ? children : null;
}
