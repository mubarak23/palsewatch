import { type NextRequest, NextResponse } from 'next/server';
import { isProtectedPath, loginRedirectPath, SESSION_COOKIE } from '@/lib/route-protection';

/**
 * Route protection (spec Phase 2): a protected page requested without a session cookie
 * redirects to `/login?next=...`. This is a fast presence check only; the API validates the
 * token, and an expired or invalid one gets a 401 that the api-client turns into the same
 * redirect. Logged-in users are not bounced away from /login (a stale cookie would loop).
 *
 * Skipped when NEXT_PUBLIC_API_MOCKING=enabled: the MSW prototype has no real session cookie.
 */
export function middleware(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_API_MOCKING === 'enabled') return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  if (!isProtectedPath(pathname) || request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.next();
  }
  return NextResponse.redirect(new URL(loginRedirectPath(pathname, search), request.url));
}

export const config = {
  // Pages only: skip API routes, Next internals and static files.
  matcher: ['/((?!api/|_next/|favicon.ico|mockServiceWorker.js|.*\\.[a-z0-9]+$).*)'],
};
