'use client';

import { SSE_SESSION_EXPIRED, SseEvent, type SseEventName } from '@pulsewatch/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { create } from 'zustand';
import { qk } from '@/lib/query-keys';
import { applyLiveEvent, resyncAfterGap } from './live-events';

export const EVENTS_URL = '/api/events/stream';
/** Spec §10.3: 1 s, 2 s, 5 s, then 10 s between attempts. */
export const RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10_000] as const;

export const reconnectDelay = (attempt: number): number =>
  RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)]!;

interface LiveState {
  /** True while the SSE stream is open. */
  connected: boolean;
  setConnected: (connected: boolean) => void;
}

/** Connection state, readable anywhere (topbar dot, check-now fallback polling). */
export const useLiveStore = create<LiveState>()((set) => ({
  connected: false,
  setConnected: (connected) => set({ connected }),
}));

export const useLiveConnected = () => useLiveStore((s) => s.connected);

const notifier = {
  error: (message: string) => toast.error(message),
  success: (message: string) => toast.success(message),
};

/**
 * Mounted once in the dashboard layout (spec §10.3). Opens `EventSource('/api/events/stream')`,
 * applies events to the query cache, and reconnects with backoff. The browser's built-in
 * retry is bypassed (the source is closed on error) so the delays are ours and a 401/429
 * can't turn into a tight loop. After a gap, on-screen data is refetched.
 */
export function useEventStream({ enabled = true }: { enabled?: boolean } = {}): boolean {
  const queryClient = useQueryClient();
  const connected = useLiveConnected();

  useEffect(() => {
    const { setConnected } = useLiveStore.getState();
    if (!enabled || typeof EventSource === 'undefined') return;

    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let hadConnection = false;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      const es = new EventSource(EVENTS_URL, { withCredentials: true });
      source = es;

      es.onopen = () => {
        attempt = 0;
        setConnected(true);
        if (hadConnection) void resyncAfterGap(queryClient);
        hadConnection = true;
      };

      es.onerror = () => {
        es.close();
        if (source !== es || stopped) return;
        source = null;
        setConnected(false);
        timer = setTimeout(connect, reconnectDelay(attempt));
        attempt += 1;
      };

      for (const name of Object.values(SseEvent) as SseEventName[]) {
        es.addEventListener(name, (msg: MessageEvent<string>) => {
          let data: unknown;
          try {
            data = JSON.parse(msg.data);
          } catch {
            return;
          }
          void applyLiveEvent(queryClient, name, data as never, notifier);
        });
      }

      // The session ended: stop for good and let a /auth/me 401 send the user to /login.
      es.addEventListener(SSE_SESSION_EXPIRED, () => {
        stopped = true;
        es.close();
        source = null;
        setConnected(false);
        void queryClient.invalidateQueries({ queryKey: qk.me });
      });
    };

    // Back/forward cache: Chrome keeps a frozen page's EventSource open, so every full
    // navigation away would leave a stream behind on the API (5 per user, then 429). Close it
    // when the page is hidden and reconnect (with a resync) if the page is restored.
    const onPageHide = () => {
      clearTimeout(timer);
      source?.close();
      source = null;
      setConnected(false);
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted || stopped || source) return;
      attempt = 0;
      connect();
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);

    connect();
    return () => {
      stopped = true;
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      clearTimeout(timer);
      source?.close();
      source = null;
      setConnected(false);
    };
  }, [enabled, queryClient]);

  return connected;
}
