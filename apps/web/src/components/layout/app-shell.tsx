'use client';

import { type ReactNode, useEffect } from 'react';
import { useLogout, useMe } from '@/features/auth/hooks';
import { useEventStream } from '@/features/realtime/use-event-stream';
import { API_MOCKING } from '@/mocks/config';
import { useUiStore } from '@/stores/ui-store';
import { AppSidebar } from './app-sidebar';
import { Topbar } from './topbar';

const LOADING_USER = { id: '', name: '…', email: '' };

/**
 * Authenticated app chrome: sidebar + topbar around the page content.
 * A 401 from `/auth/me` triggers the api-client's redirect to /login.
 * TODO(phase-2): middleware.ts redirects before render when the cookie is missing.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const logout = useLogout();
  const user = me.data?.user ?? LOADING_USER;
  const slug = me.data?.workspace.slug ?? '';
  // Live updates need the real API (fully mocked mode has no stream to connect to).
  const liveConnected = useEventStream({ enabled: API_MOCKING !== 'enabled' });

  useEffect(() => {
    void useUiStore.persist.rehydrate();
  }, []);

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-[3px] focus:ring-ring/50"
      >
        Skip to content
      </a>
      <AppSidebar statusPageSlug={slug} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={user}
          statusPageSlug={slug}
          liveConnected={liveConnected}
          onLogout={() => logout.mutate()}
        />
        <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
          <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 md:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
