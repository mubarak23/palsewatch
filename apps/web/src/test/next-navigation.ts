/**
 * Test double for `next/navigation` with a real (in-memory) URL:
 * `push`/`replace` update the search params and re-render subscribers.
 *
 *   vi.mock('next/navigation', () => import('@/test/next-navigation'));
 */
import { useSyncExternalStore } from 'react';
import { vi } from 'vitest';

let pathname = '/';
let searchParams = new URLSearchParams();
const listeners = new Set<() => void>();

function setHref(href: string) {
  const [path = '/', qs = ''] = href.split('?');
  pathname = path;
  searchParams = new URLSearchParams(qs);
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const routerMock = {
  push: vi.fn((href: string) => setHref(href)),
  replace: vi.fn((href: string) => setHref(href)),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
};

/** Reset to a URL before each test. */
export function resetNavigation(href = '/') {
  Object.values(routerMock).forEach((fn) => fn.mockClear());
  setHref(href);
}

/** Current URL as "path?query", for assertions. */
export function currentHref(): string {
  const qs = searchParams.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export function useRouter() {
  return routerMock;
}

export function useSearchParams() {
  return useSyncExternalStore(subscribe, () => searchParams);
}

export function usePathname() {
  return useSyncExternalStore(subscribe, () => pathname);
}

export function redirect(href: string): never {
  throw new Error(`redirect(${href})`);
}

export function notFound(): never {
  throw new Error('notFound()');
}
