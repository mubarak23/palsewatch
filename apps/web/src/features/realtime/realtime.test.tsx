import { type MonitorDto, MonitorStatus, type Paginated } from '@pulsewatch/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { qk } from '@/lib/query-keys';
import { applyLiveEvent } from './live-events';
import { reconnectDelay, useEventStream, useLiveStore } from './use-event-stream';

const monitor = (over: Partial<MonitorDto> = {}): MonitorDto => ({
  id: 'm1',
  name: 'Payment API',
  url: 'https://payments.example.com/health',
  method: 'GET',
  intervalSeconds: 60,
  timeoutMs: 5000,
  expectedStatus: 200,
  expectedBodyContains: null,
  requestBody: null,
  headers: {},
  alertsEnabled: true,
  showOnStatusPage: true,
  status: MonitorStatus.UP,
  responseTimeMs: 100,
  httpStatus: 200,
  uptimePercentage: 100,
  lastCheckedAt: '2026-12-23T10:00:00.000Z',
  sslExpiresAt: null,
  openIncidentId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

const page = (...data: MonitorDto[]): Paginated<MonitorDto> => ({
  data,
  meta: { page: 1, limit: 20, total: data.length, totalPages: 1 },
});

const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

const notify = () => ({ error: vi.fn(), success: vi.fn() });

describe('applyLiveEvent', () => {
  it('monitor.checked patches the detail and list caches', async () => {
    const qc = newClient();
    qc.setQueryData(qk.monitors.detail('m1'), monitor());
    const listKey = qk.monitors.list({ page: 1, limit: 20 });
    qc.setQueryData(listKey, page(monitor(), monitor({ id: 'm2', name: 'Other' })));

    await applyLiveEvent(
      qc,
      'monitor.checked',
      {
        monitorId: 'm1',
        result: 'FAILURE' as never,
        httpStatus: 503,
        responseTimeMs: 80,
        checkedAt: '2026-12-23T10:01:00.000Z',
        status: MonitorStatus.DOWN,
      },
      notify(),
    );

    const patched = {
      status: 'DOWN',
      httpStatus: 503,
      responseTimeMs: 80,
      lastCheckedAt: '2026-12-23T10:01:00.000Z',
    };
    expect(qc.getQueryData(qk.monitors.detail('m1'))).toMatchObject(patched);
    const list = qc.getQueryData<Paginated<MonitorDto>>(listKey)!;
    expect(list.data[0]).toMatchObject(patched);
    expect(list.data[1]).toEqual(monitor({ id: 'm2', name: 'Other' }));
  });

  it('live events do not mark a list waiting for a refetch as fresh (new monitor shows up)', async () => {
    const qc = newClient();
    const listKey = qk.monitors.list({ page: 1, limit: 20 });
    const otherKey = qk.monitors.list({ page: 2, limit: 20 });
    qc.setQueryData(listKey, page(monitor({ id: 'm2', name: 'Other' })));
    qc.setQueryData(otherKey, page(monitor()));
    // Creating m1 invalidates every list; the list page is not mounted, so nothing refetches yet.
    await qc.invalidateQueries({ queryKey: qk.monitors.all, refetchType: 'none' });
    const before = qc.getQueryState(listKey)!.dataUpdatedAt;

    // The new monitor's first check arrives while the user is on its details page.
    await applyLiveEvent(
      qc,
      'monitor.checked',
      {
        monitorId: 'm1',
        result: 'SUCCESS' as never,
        httpStatus: 200,
        responseTimeMs: 40,
        checkedAt: '2026-12-23T10:01:00.000Z',
        status: MonitorStatus.UP,
      },
      notify(),
    );

    // Both pages still refetch when /monitors mounts, so the new monitor appears.
    expect(qc.getQueryState(listKey)).toMatchObject({ isInvalidated: true, dataUpdatedAt: before });
    expect(qc.getQueryState(otherKey)!.isInvalidated).toBe(true);
    expect(qc.getQueryData(otherKey)).toEqual(page(monitor()));
  });

  it('live events leave list pages without that monitor untouched', async () => {
    const qc = newClient();
    const listKey = qk.monitors.list({ page: 1, limit: 20 });
    const data = page(monitor({ id: 'm2', name: 'Other' }));
    qc.setQueryData(listKey, data);
    const before = qc.getQueryState(listKey)!.dataUpdatedAt;
    await new Promise((r) => setTimeout(r, 5));

    await applyLiveEvent(
      qc,
      'monitor.status_changed',
      { monitorId: 'm1', from: MonitorStatus.PENDING, to: MonitorStatus.UP },
      notify(),
    );

    expect(qc.getQueryData(listKey)).toBe(data);
    expect(qc.getQueryState(listKey)!.dataUpdatedAt).toBe(before);
  });

  it('monitor.checked never moves a monitor back to an older result', async () => {
    const qc = newClient();
    qc.setQueryData(qk.monitors.detail('m1'), monitor());
    await applyLiveEvent(
      qc,
      'monitor.checked',
      {
        monitorId: 'm1',
        result: 'FAILURE' as never,
        httpStatus: 503,
        responseTimeMs: 80,
        checkedAt: '2026-12-23T09:59:00.000Z',
        status: MonitorStatus.DOWN,
      },
      notify(),
    );
    expect(qc.getQueryData(qk.monitors.detail('m1'))).toEqual(monitor());
  });

  it('monitor.checked refetches that monitor’s checks and the dashboard feed', async () => {
    const qc = newClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    await applyLiveEvent(
      qc,
      'monitor.checked',
      {
        monitorId: 'm1',
        result: 'SUCCESS' as never,
        httpStatus: 200,
        responseTimeMs: 90,
        checkedAt: '2026-12-23T10:01:00.000Z',
        status: MonitorStatus.UP,
      },
      notify(),
    );
    expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([
      ['monitors', 'm1', 'checks'],
      ['monitors', 'm1', 'metrics'],
      qk.dashboard.latestChecks,
    ]);
  });

  it('status changes toast DOWN in red and recoveries in green, by monitor name', async () => {
    const qc = newClient();
    qc.setQueryData(qk.monitors.detail('m1'), monitor());
    const n = notify();

    await applyLiveEvent(
      qc,
      'monitor.status_changed',
      { monitorId: 'm1', from: MonitorStatus.UP, to: MonitorStatus.DOWN },
      n,
    );
    expect(n.error).toHaveBeenCalledWith('Payment API is DOWN');
    expect(qc.getQueryData<MonitorDto>(qk.monitors.detail('m1'))!.status).toBe('DOWN');

    await applyLiveEvent(
      qc,
      'monitor.status_changed',
      { monitorId: 'm1', from: MonitorStatus.DOWN, to: MonitorStatus.UP },
      n,
    );
    expect(n.success).toHaveBeenCalledWith('Payment API recovered');
  });

  it('pausing, resuming and the first UP of a new monitor are silent', async () => {
    const qc = newClient();
    qc.setQueryData(qk.monitors.detail('m1'), monitor());
    const n = notify();
    for (const [from, to] of [
      [MonitorStatus.DOWN, MonitorStatus.PAUSED],
      [MonitorStatus.PAUSED, MonitorStatus.PENDING],
      [MonitorStatus.PENDING, MonitorStatus.UP],
    ] as const) {
      await applyLiveEvent(qc, 'monitor.status_changed', { monitorId: 'm1', from, to }, n);
    }
    expect(n.error).not.toHaveBeenCalled();
    expect(n.success).not.toHaveBeenCalled();
  });

  it('incident events refetch incidents, the dashboard and the monitor (banner)', async () => {
    const qc = newClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    await applyLiveEvent(
      qc,
      'incident.opened',
      { incidentId: 'i1', monitorId: 'm1', title: 'Payment API is down' },
      notify(),
    );
    expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([
      qk.incidents.all,
      qk.dashboard.recentIncidents,
      ['dashboard', 'overview'],
      qk.monitors.detail('m1'),
    ]);
  });
});

/** Minimal EventSource stand-in: tests drive open/error/messages by hand. */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((e: MessageEvent<string>) => void)[]>();

  constructor(
    public url: string,
    public init?: EventSourceInit,
  ) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(name: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), fn]);
  }
  close() {
    this.closed = true;
  }
  emit(name: string, data: unknown) {
    for (const fn of this.listeners.get(name) ?? []) {
      fn({ data: JSON.stringify(data) } as MessageEvent<string>);
    }
  }
}

const latest = () => FakeEventSource.instances.at(-1)!;

describe('useEventStream', () => {
  let qc: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    qc = newClient();
    useLiveStore.setState({ connected: false });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('backs off 1 s, 2 s, 5 s, then 10 s', () => {
    expect([0, 1, 2, 3, 4, 9].map(reconnectDelay)).toEqual([
      1000, 2000, 5000, 10_000, 10_000, 10_000,
    ]);
  });

  it('connects to /api/events/stream with credentials and reports the connection', () => {
    const { result } = renderHook(() => useEventStream(), { wrapper });
    expect(latest().url).toBe('/api/events/stream');
    expect(latest().init).toEqual({ withCredentials: true });
    expect(result.current).toBe(false);

    act(() => latest().onopen?.());
    expect(result.current).toBe(true);
  });

  it('reconnects with backoff, resets it after a successful open, and resyncs after a gap', () => {
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useEventStream(), { wrapper });
    act(() => latest().onopen?.());
    expect(spy).not.toHaveBeenCalled(); // first connection: nothing missed

    act(() => latest().onerror?.());
    expect(result.current).toBe(false);
    expect(FakeEventSource.instances[0]!.closed).toBe(true);
    act(() => vi.advanceTimersByTime(999));
    expect(FakeEventSource.instances).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(FakeEventSource.instances).toHaveLength(2);

    act(() => latest().onerror?.()); // still down: next wait is 2 s
    act(() => vi.advanceTimersByTime(1999));
    expect(FakeEventSource.instances).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(FakeEventSource.instances).toHaveLength(3);

    act(() => latest().onopen?.());
    expect(result.current).toBe(true);
    expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([
      qk.monitors.all,
      qk.dashboard.all,
      qk.incidents.all,
    ]);

    act(() => latest().onerror?.()); // backoff restarted at 1 s
    act(() => vi.advanceTimersByTime(1000));
    expect(FakeEventSource.instances).toHaveLength(4);
  });

  it('applies events to the cache', () => {
    qc.setQueryData(qk.monitors.detail('m1'), monitor());
    renderHook(() => useEventStream(), { wrapper });
    act(() => latest().onopen?.());
    act(() =>
      latest().emit('monitor.checked', {
        monitorId: 'm1',
        result: 'SUCCESS',
        httpStatus: 200,
        responseTimeMs: 42,
        checkedAt: '2026-12-23T10:05:00.000Z',
        status: 'UP',
      }),
    );
    expect(qc.getQueryData<MonitorDto>(qk.monitors.detail('m1'))).toMatchObject({
      responseTimeMs: 42,
      lastCheckedAt: '2026-12-23T10:05:00.000Z',
    });
  });

  it('stops for good when the session expires and rechecks the session', () => {
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useEventStream(), { wrapper });
    act(() => latest().onopen?.());
    act(() => latest().emit('session.expired', {}));
    expect(result.current).toBe(false);
    expect(latest().closed).toBe(true);
    expect(spy).toHaveBeenCalledWith({ queryKey: qk.me });

    act(() => latest().onerror?.());
    act(() => vi.advanceTimersByTime(60_000));
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('closes the stream when the page is hidden and reconnects if it comes back from the bfcache', () => {
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useEventStream(), { wrapper });
    act(() => latest().onopen?.());

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(latest().closed).toBe(true);
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(60_000)); // no reconnect while hidden
    expect(FakeEventSource.instances).toHaveLength(1);

    // A normal (non-persisted) pageshow is the first load: nothing to do.
    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    });
    expect(FakeEventSource.instances).toHaveLength(1);

    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    expect(FakeEventSource.instances).toHaveLength(2);
    act(() => latest().onopen?.());
    expect(result.current).toBe(true);
    expect(spy).toHaveBeenCalledWith({ queryKey: qk.monitors.all }); // resync after the gap
  });

  it('closes the stream on unmount and does not connect when disabled', () => {
    const { unmount } = renderHook(() => useEventStream(), { wrapper });
    unmount();
    expect(latest().closed).toBe(true);
    act(() => vi.advanceTimersByTime(60_000));
    expect(FakeEventSource.instances).toHaveLength(1);

    renderHook(() => useEventStream({ enabled: false }), { wrapper });
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
