/**
 * NEXT_PUBLIC_API_MOCKING:
 * - `enabled`:  every endpoint is mocked (Phase 1 prototype, no API needed)
 * - `partial`:  auth and monitor CRUD hit the real API; later-phase endpoints are mocked
 * - anything else (`disabled`): no mocking
 */
export type ApiMocking = 'enabled' | 'partial' | 'disabled';

export function parseApiMocking(value: string | undefined): ApiMocking {
  return value === 'enabled' || value === 'partial' ? value : 'disabled';
}

export const API_MOCKING = parseApiMocking(process.env.NEXT_PUBLIC_API_MOCKING);
