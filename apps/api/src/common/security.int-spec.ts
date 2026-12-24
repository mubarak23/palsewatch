import { createServer } from 'node:http';
import request from 'supertest';
import { createTestApp, registerUser, type TestApp } from '../test/app';
import { apiHelmet } from './setup-app';

describe('security headers (helmet)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t?.close());

  it.each(['/api/health', '/api/auth/me', '/api/public/status/nobody-zz00'])(
    'are set on %s, with no X-Powered-By',
    async (path) => {
      const res = await t.http().get(path);
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none';frame-ancestors 'none'",
      );
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
      expect(res.headers['x-powered-by']).toBeUndefined();
      // Not production: no HSTS.
      expect(res.headers['strict-transport-security']).toBeUndefined();
    },
  );

  it('keep JSON bodies and cookies working', async () => {
    await t.reset();
    const session = await registerUser(t);
    const res = await t.http().get('/api/auth/me').set('Cookie', session.cookie).expect(200);
    expect(res.body.user.email).toBe(session.user.email);
  });

  it('send HSTS (2 years, subdomains, no preload) only in production', async () => {
    const helmetProd = apiHelmet(true);
    const server = createServer((req, res) => helmetProd(req, res, () => res.end('{}')));
    const res = await request(server).get('/').expect(200);
    expect(res.headers['strict-transport-security']).toBe('max-age=63072000; includeSubDomains');
  });
});

describe('client IP behind proxies (TRUST_PROXY_HOPS)', () => {
  let limited: TestApp;
  beforeAll(async () => {
    limited = await createTestApp({ throttle: { enabled: true } });
    // Production behind Vercel: X-Forwarded-For is "<client>, <Vercel server>" and the API's
    // load balancer is the socket peer, so 2 hops are trusted.
    limited.app.set('trust proxy', 2);
  });
  afterAll(() => limited?.close());

  const login = (forwardedFor: string) =>
    limited
      .http()
      .post('/api/auth/login')
      .set('X-Forwarded-For', forwardedFor)
      .send({ email: 'x@example.com', password: 'x' });

  it('throttles logged-out requests per client, not per proxy', async () => {
    for (let i = 0; i < 10; i++) await login('203.0.113.7, 76.76.21.21').expect(401);
    await login('203.0.113.7, 76.76.21.21').expect(429);
    // Another visitor through the same Vercel server is not affected.
    await login('198.51.100.4, 76.76.21.21').expect(401);
  });
});
