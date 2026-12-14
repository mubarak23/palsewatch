import { afterEach, vi } from 'vitest';
import { ApiError, apiFetch, buildQueryString, setUnauthorizedHandler } from './api-client';

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn().mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
});

describe('buildQueryString', () => {
  it('skips empty values', () => {
    expect(buildQueryString({ page: 2, search: '', status: undefined, sort: '-name' })).toBe(
      '?page=2&sort=-name',
    );
    expect(buildQueryString()).toBe('');
  });
});

describe('apiFetch', () => {
  it('calls /api with credentials and JSON body', async () => {
    const fetchFn = mockFetch(201, { id: '1' });
    const data = await apiFetch<{ id: string }>('/monitors', { method: 'POST', body: { a: 1 } });
    expect(data).toEqual({ id: '1' });
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${window.location.origin}/api/monitors`);
    expect(init.credentials).toBe('include');
    expect(init.body).toBe('{"a":1}');
  });

  it('throws ApiError with details', async () => {
    mockFetch(400, {
      statusCode: 400,
      error: 'Bad Request',
      message: 'Validation failed',
      details: [{ field: 'url', message: 'bad' }],
    });
    await expect(apiFetch('/monitors')).rejects.toMatchObject({
      status: 400,
      message: 'Validation failed',
      details: [{ field: 'url', message: 'bad' }],
    });
  });

  it('calls the unauthorized handler on 401', async () => {
    mockFetch(401, { statusCode: 401, error: 'Unauthorized', message: 'Unauthorized' });
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    await expect(apiFetch('/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledOnce();
  });
});
