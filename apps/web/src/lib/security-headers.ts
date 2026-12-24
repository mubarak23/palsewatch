/**
 * Security headers for every page (spec §14 Phase 6). Imported by next.config.ts, so this file
 * must not use the `@/` alias or anything Next-specific.
 */

export interface SecurityHeaderOptions {
  /** `next dev`: React and hot reload need eval and a websocket. */
  dev: boolean;
  /** Served over https (production): HSTS and upgrade-insecure-requests. */
  secure: boolean;
}

/**
 * Static CSP. Scripts allow 'unsafe-inline' because Next's inline bootstrap scripts and the
 * theme script have no nonce; a nonce would force every page (including the cached public
 * status page) to render per request. Everything else is same-origin only: the API and the
 * SSE stream go through the Next.js rewrite, fonts are self-hosted by next/font.
 */
export function contentSecurityPolicy({ dev, secure }: SecurityHeaderOptions): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'"], // charts and Radix set inline styles
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", ...(dev ? ['ws:', 'wss:'] : [])],
    'worker-src': ["'self'", 'blob:'], // MSW mock service worker
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const parts = Object.entries(directives).map(([name, values]) => `${name} ${values.join(' ')}`);
  if (secure) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

export function securityHeaders(opts: SecurityHeaderOptions): { key: string; value: string }[] {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(opts) },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
    },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    // No preload: hard to undo, wait until the production domain is settled.
    ...(opts.secure
      ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
      : []),
  ];
}
