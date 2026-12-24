/**
 * NEXT_PUBLIC_API_MOCKING:
 * - `enabled`:  every browser request is mocked (no API needed)
 * - anything else (`disabled`): no mocking. The old `partial` value (Phases 2–5) now means
 *   `disabled`, since the API serves every endpoint.
 */
export type ApiMocking = 'enabled' | 'disabled';

export function parseApiMocking(value: string | undefined): ApiMocking {
  return value === 'enabled' ? 'enabled' : 'disabled';
}

export const API_MOCKING = parseApiMocking(process.env.NEXT_PUBLIC_API_MOCKING);
