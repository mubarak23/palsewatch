/** Route groups for `middleware.ts`. Kept separate so they can be unit tested. */

export const SESSION_COOKIE = 'pw_session';

/** Pages that need a session (the `(dashboard)` route group). */
export const PROTECTED_PREFIXES = [
  '/dashboard',
  '/monitors',
  '/incidents',
  '/alerts',
  '/settings',
  '/dev',
] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** `/login?next=<original path + query>` for a protected page requested without a session. */
export function loginRedirectPath(pathname: string, search: string): string {
  return `/login?next=${encodeURIComponent(pathname + search)}`;
}
