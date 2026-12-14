'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { API_MOCKING } from './config';

const MOCKING_ENABLED = API_MOCKING !== 'disabled';

let starting: Promise<unknown> | null = null;

/** Starts the MSW service worker once (safe under React strict-mode double effects). */
function startWorker(): Promise<unknown> {
  starting ??= import('./browser').then(({ createWorker }) =>
    createWorker(API_MOCKING === 'partial' ? 'partial' : 'enabled').start({
      onUnhandledRequest: 'bypass',
      quiet: true,
    }),
  );
  return starting;
}

/**
 * When NEXT_PUBLIC_API_MOCKING is `enabled` or `partial`, holds rendering until the MSW worker is active so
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
