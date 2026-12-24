import type { PublicStatusDto } from '@pulsewatch/shared';

/** Same rule as the API: lowercase letters, digits and single hyphens, at most 60 chars. */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isValidSlug = (slug: string) => slug.length <= 60 && SLUG_RE.test(slug);

/** Server-side: the page re-renders at most every 30 s (the API caches for 30 s too). */
export const STATUS_REVALIDATE_SECONDS = 30;

const apiBase = () => process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/**
 * Loads a public status page from the API (server only; the browser never calls it).
 * Returns null for an unknown slug or a disabled page; throws on any other failure, so a
 * stale page keeps being served if the API is briefly down during revalidation.
 */
export async function fetchPublicStatus(slug: string): Promise<PublicStatusDto | null> {
  if (!isValidSlug(slug)) return null;
  const res = await fetch(`${apiBase()}/api/public/status/${encodeURIComponent(slug)}`, {
    next: { revalidate: STATUS_REVALIDATE_SECONDS },
    headers: { Accept: 'application/json' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Status page request failed with ${res.status}`);
  return (await res.json()) as PublicStatusDto;
}
