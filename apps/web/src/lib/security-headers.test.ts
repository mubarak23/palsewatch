import { contentSecurityPolicy, securityHeaders } from './security-headers';

const header = (opts: { dev: boolean; secure: boolean }, key: string) =>
  securityHeaders(opts).find((h) => h.key === key)?.value;

describe('contentSecurityPolicy', () => {
  it('production: same-origin only, inline scripts allowed, no eval or websockets', () => {
    const csp = contentSecurityPolicy({ dev: false, secure: true });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'unsafe-inline';");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("connect-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp.endsWith('upgrade-insecure-requests')).toBe(true);
  });

  it('dev: eval and websockets for React and hot reload, no https upgrade', () => {
    const csp = contentSecurityPolicy({ dev: true, secure: false });
    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' ws: wss:");
    expect(csp).not.toContain('upgrade-insecure-requests');
  });
});

describe('securityHeaders', () => {
  it('always sends the basic headers', () => {
    const opts = { dev: false, secure: false };
    expect(header(opts, 'X-Content-Type-Options')).toBe('nosniff');
    expect(header(opts, 'X-Frame-Options')).toBe('DENY');
    expect(header(opts, 'Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(header(opts, 'Permissions-Policy')).toContain('camera=()');
    expect(header(opts, 'Cross-Origin-Opener-Policy')).toBe('same-origin');
  });

  it('sends HSTS (2 years, subdomains, no preload) only over https', () => {
    expect(header({ dev: false, secure: false }, 'Strict-Transport-Security')).toBeUndefined();
    expect(header({ dev: false, secure: true }, 'Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains',
    );
  });
});
