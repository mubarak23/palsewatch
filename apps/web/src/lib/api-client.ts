import type { ApiErrorBody, ApiErrorDetail } from '@pulsewatch/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: QueryParams;
  signal?: AbortSignal;
}

let unauthorizedHandler: (() => void) | null = null;

/** Registered once by the app providers: clears the query cache and redirects to /login. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function buildQueryString(query?: QueryParams): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function isErrorBody(v: unknown): v is Partial<ApiErrorBody> {
  return typeof v === 'object' && v !== null;
}

/** Calls `/api${path}` on the Next.js origin (rewritten to the API). Throws `ApiError` on non-2xx. */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { method = 'GET', body, query, signal } = options;
  const hasBody = body !== undefined;

  // Absolute URL so the same code works in the browser and in Node (tests with MSW).
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const res = await fetch(`${origin}/api${path}${buildQueryString(query)}`, {
    method,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    },
    body: hasBody ? JSON.stringify(body) : undefined,
    signal,
  });

  if (res.status === 204) return undefined as T;

  const data: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    const err = isErrorBody(data)
      ? new ApiError(res.status, data.message ?? res.statusText, data.details ?? [])
      : new ApiError(res.status, res.statusText || 'Request failed');
    if (res.status === 401) unauthorizedHandler?.();
    throw err;
  }

  return data as T;
}
