import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CheckErrorType, CheckResult } from '@pulsewatch/shared';
import { type CheckRequest, type SafeHttpOptions, safeHttpCheck, USER_AGENT } from './client';
import { type CheckedTarget, checkTarget, type ResolveHost } from './guard';

// ---------- local test server ----------

let server: Server;
let port: number;
let lastRequest:
  { method?: string; path: string; headers: IncomingMessage['headers']; body: string } | undefined;

/** Reads the request body first, so tests can assert what a POST sent. */
function route(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => handle(req, res, Buffer.concat(chunks).toString('utf8')));
}

function handle(req: IncomingMessage, res: ServerResponse, body: string) {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  lastRequest = { method: req.method, path, headers: req.headers, body };
  const send = (status: number, body = '', headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'text/plain', ...headers });
    res.end(body);
  };

  if (path === '/ok') return send(200, 'ok body');
  if (path === '/echo') {
    return send(200, JSON.stringify({ method: req.method, headers: req.headers }), {
      'content-type': 'application/json',
    });
  }
  if (path.startsWith('/status/')) {
    return send(Number(path.split('/')[2]), 'Service Unavailable', { server: 'test-server' });
  }
  if (path === '/slow') return void setTimeout(() => send(200, 'late'), 2000);
  if (path === '/slow-body') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.write('start ');
    return void setTimeout(() => res.end('end'), 2000);
  }
  if (path.startsWith('/redirect/')) {
    const n = Number(path.split('/')[2]);
    return send(302, '', { location: n <= 1 ? '/ok' : `/redirect/${n - 1}` });
  }
  if (path === '/relative') return send(302, '', { location: 'ok' });
  if (path === '/loop') return send(302, '', { location: '/loop' });
  if (path === '/moved') return send(301, '', { location: '/ok' });
  if (path === '/see-other') return send(303, '', { location: '/echo' });
  if (path === '/found-echo') return send(302, '', { location: '/echo' });
  if (path === '/temporary') return send(307, '', { location: '/echo' });
  if (path === '/permanent') return send(308, '', { location: '/echo' });
  if (path === '/to-loopback') {
    return send(302, '', { location: `http://127.0.0.1:${port}/ok` });
  }
  if (path === '/to-v6-private')
    return send(302, '', { location: `http://[fd12:3456::1]:${port}/ok` });
  if (path === '/to-v6-metadata')
    return send(307, '', { location: 'http://[::a9fe:a9fe]/latest/' });
  if (path === '/to-ftp') return send(302, '', { location: 'ftp://files.example.com/' });
  if (path === '/needle') return send(200, 'hello needle world');
  if (path === '/needle-at-end') return send(200, `${'a'.repeat(100_000)}needle`);
  if (path === '/huge') {
    // ~5 MB: the client must stop reading at the limit, not buffer all of it.
    res.writeHead(200, { 'content-type': 'text/plain' });
    let sent = 0;
    const chunk = 'b'.repeat(64 * 1024);
    const pump = () => {
      while (sent < 5_000_000) {
        sent += chunk.length;
        if (!res.write(chunk)) return void res.once('drain', pump);
      }
      res.end();
    };
    return pump();
  }
  return send(404, 'not found');
}

beforeAll(async () => {
  server = createServer(route);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

// ---------- guards ----------

/** Fake DNS: these names don't exist, so reaching the server proves the IP was pinned. */
const FAKE_DNS: Record<string, string[]> = {
  'app.test': ['127.0.0.1'],
  'pinned.test': ['127.0.0.1'],
  'evil-rebind.test': ['127.0.0.1'],
};
const fakeResolve: ResolveHost = async (host) => {
  const found = FAKE_DNS[host];
  if (!found) throw Object.assign(new Error(`ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
  return found;
};
const anyPort = { has: () => true } as unknown as ReadonlySet<string>;

/** ALLOW_PRIVATE_TARGETS scoped to the test: local server reachable, still a real guard. */
const permissiveGuard = (url: string) =>
  checkTarget(url, { allowPrivate: true, resolve: fakeResolve, allowedPorts: anyPort });

/** Private targets disallowed, except the first hop `trusted.test` (the local server). */
const strictGuard = async (url: string): Promise<CheckedTarget> => {
  const parsed = new URL(url);
  if (parsed.hostname === 'trusted.test') return { url: parsed, addresses: ['127.0.0.1'] };
  return checkTarget(url, { allowPrivate: false, resolve: fakeResolve, allowedPorts: anyPort });
};

const base = (): SafeHttpOptions => ({
  guard: permissiveGuard,
  maxRedirects: 5,
  maxBodyBytes: 65_536,
});

const req = (path: string, over: Partial<CheckRequest> = {}): CheckRequest => ({
  url: `http://app.test:${port}${path}`,
  method: 'GET',
  timeoutMs: 5000,
  expectedStatus: 200,
  expectedBodyContains: null,
  headers: {},
  ...over,
});

const check = (r: CheckRequest, opts: Partial<SafeHttpOptions> = {}) =>
  safeHttpCheck(r, { ...base(), ...opts });

// ---------- tests ----------

describe('safeHttpCheck', () => {
  it('succeeds on the expected status, without diagnostics', async () => {
    const out = await check(req('/ok'));
    expect(out).toEqual({
      result: CheckResult.SUCCESS,
      httpStatus: 200,
      responseTimeMs: expect.any(Number),
      errorType: null,
      errorMessage: null,
    });
    expect(out.responseTimeMs).toBeGreaterThanOrEqual(0);
  });

  it('pins the connection to the validated IP and keeps the original Host', async () => {
    // pinned.test only exists in the fake resolver, so system DNS would fail.
    const out = await check(req('/echo', { url: `http://pinned.test:${port}/echo` }));
    expect(out.result).toBe(CheckResult.SUCCESS);
    expect(lastRequest?.headers.host).toBe(`pinned.test:${port}`);
  });

  it('sends the PulseWatch User-Agent and user headers, but never a user Host', async () => {
    await check(
      req('/echo', {
        headers: { 'X-Api-Key': 'secret', Host: 'evil.example.com', 'content-length': '5' },
      }),
    );
    expect(lastRequest?.headers).toMatchObject({
      'user-agent': USER_AGENT,
      'x-api-key': 'secret',
      host: `app.test:${port}`,
    });
    expect(lastRequest?.headers['content-length']).toBeUndefined();
  });

  it('supports HEAD', async () => {
    const out = await check(req('/ok', { method: 'HEAD' }));
    expect(out.result).toBe(CheckResult.SUCCESS);
    expect(lastRequest?.method).toBe('HEAD');
  });

  it('maps a 503 to UNEXPECTED_STATUS with diagnostics', async () => {
    const out = await check(req('/status/503'));
    expect(out).toMatchObject({
      result: CheckResult.FAILURE,
      httpStatus: 503,
      errorType: CheckErrorType.UNEXPECTED_STATUS,
      errorMessage: 'Expected 200, got 503',
      diagnostics: {
        resolvedIp: '127.0.0.1',
        redirectChain: [],
        responseHeaders: expect.objectContaining({ server: 'test-server' }),
        bodySnippet: 'Service Unavailable',
      },
    });
  });

  it('maps a slow response to TIMEOUT', async () => {
    const out = await check(req('/slow', { timeoutMs: 300 }));
    expect(out).toMatchObject({
      result: CheckResult.FAILURE,
      httpStatus: null,
      errorType: CheckErrorType.TIMEOUT,
      errorMessage: 'Request timed out after 300 ms',
    });
    expect(out.responseTimeMs).toBeGreaterThanOrEqual(250);
    expect(out.responseTimeMs).toBeLessThan(1500);
  });

  it('times out while reading a slow body when the body is needed', async () => {
    const out = await check(req('/slow-body', { timeoutMs: 300, expectedBodyContains: 'end' }));
    expect(out.errorType).toBe(CheckErrorType.TIMEOUT);
  });

  it('follows redirects, re-resolving relative locations', async () => {
    expect((await check(req('/redirect/3'))).result).toBe(CheckResult.SUCCESS);
    expect((await check(req('/relative'))).result).toBe(CheckResult.SUCCESS);
  });

  describe('POST', () => {
    it('sends the body as JSON when it parses as JSON', async () => {
      const out = await check(req('/echo', { method: 'POST', requestBody: '{"ping":true}' }));
      expect(out.result).toBe(CheckResult.SUCCESS);
      expect(lastRequest).toMatchObject({ method: 'POST', body: '{"ping":true}' });
      expect(lastRequest?.headers['content-type']).toBe('application/json');
      expect(lastRequest?.headers['content-length']).toBe('13');
    });

    it('sends other bodies as plain text, and keeps a user Content-Type', async () => {
      await check(req('/echo', { method: 'POST', requestBody: 'a=1&b=2' }));
      expect(lastRequest?.headers['content-type']).toBe('text/plain; charset=utf-8');

      await check(
        req('/echo', {
          method: 'POST',
          requestBody: 'a=1&b=2',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        }),
      );
      expect(lastRequest?.headers['content-type']).toBe('application/x-www-form-urlencoded');
      expect(lastRequest?.body).toBe('a=1&b=2');
    });

    it('sends an empty POST with Content-Length 0 and no Content-Type', async () => {
      await check(req('/echo', { method: 'POST', requestBody: null }));
      expect(lastRequest).toMatchObject({ method: 'POST', body: '' });
      expect(lastRequest?.headers['content-length']).toBe('0');
      expect(lastRequest?.headers['content-type']).toBeUndefined();
    });

    it('never sends a body with GET or HEAD', async () => {
      await check(req('/echo', { method: 'GET', requestBody: 'ignored' }));
      expect(lastRequest).toMatchObject({ method: 'GET', body: '' });
      expect(lastRequest?.headers['content-type']).toBeUndefined();
    });

    it.each([307, 308])('repeats the POST and its body after a %i', async (status) => {
      const path = status === 307 ? '/temporary' : '/permanent';
      const out = await check(req(path, { method: 'POST', requestBody: '{"a":1}' }));
      expect(out.result).toBe(CheckResult.SUCCESS);
      expect(lastRequest).toMatchObject({ method: 'POST', path: '/echo', body: '{"a":1}' });
    });

    it.each([
      [302, '/found-echo'],
      [301, '/moved'],
      [303, '/see-other'],
    ])('turns into a GET without the body after a %i', async (_status, path) => {
      const out = await check(req(path, { method: 'POST', requestBody: '{"a":1}' }));
      expect(out.result).toBe(CheckResult.SUCCESS);
      expect(lastRequest).toMatchObject({ method: 'GET', body: '' });
      expect(lastRequest?.headers['content-type']).toBeUndefined();
    });
  });

  it('switches to GET after a 303', async () => {
    const out = await check(req('/see-other', { method: 'HEAD' }));
    expect(out.result).toBe(CheckResult.SUCCESS);
    expect(lastRequest?.method).toBe('GET');
  });

  it('records the redirect chain in failure diagnostics', async () => {
    const out = await check(req('/redirect/2', { expectedStatus: 204 }));
    expect(out.errorMessage).toBe('Expected 204, got 200');
    expect(out.diagnostics?.redirectChain).toEqual([
      `http://app.test:${port}/redirect/2`,
      `http://app.test:${port}/redirect/1`,
    ]);
  });

  it('maps a redirect loop to TOO_MANY_REDIRECTS', async () => {
    const out = await check(req('/loop'));
    expect(out).toMatchObject({
      result: CheckResult.FAILURE,
      errorType: CheckErrorType.TOO_MANY_REDIRECTS,
      errorMessage: 'Stopped after 5 redirects',
    });
    expect(out.diagnostics?.redirectChain).toHaveLength(6);
  });

  it('respects CHECK_MAX_REDIRECTS', async () => {
    expect((await check(req('/redirect/2'), { maxRedirects: 1 })).errorType).toBe(
      CheckErrorType.TOO_MANY_REDIRECTS,
    );
    expect((await check(req('/redirect/1'), { maxRedirects: 1 })).result).toBe(CheckResult.SUCCESS);
  });

  it('does not follow redirects when a 3xx is expected', async () => {
    const out = await check(req('/moved', { expectedStatus: 301 }));
    expect(out).toMatchObject({ result: CheckResult.SUCCESS, httpStatus: 301 });
  });

  it('blocks a redirect to a private address (BLOCKED_TARGET)', async () => {
    const out = await check(
      req('/to-loopback', { url: `http://trusted.test:${port}/to-loopback` }),
      { guard: strictGuard },
    );
    expect(out).toMatchObject({
      result: CheckResult.FAILURE,
      errorType: CheckErrorType.BLOCKED_TARGET,
      httpStatus: null,
    });
    expect(out.diagnostics?.redirectChain).toEqual([`http://trusted.test:${port}/to-loopback`]);
  });

  it.each([
    ['an IPv6 unique-local literal', '/to-v6-private'],
    ['metadata embedded in IPv6', '/to-v6-metadata'],
  ])('blocks a redirect to %s', async (_label, path) => {
    lastRequest = undefined;
    const out = await check(req(path, { url: `http://trusted.test:${port}${path}` }), {
      guard: strictGuard,
    });
    expect(out).toMatchObject({ errorType: CheckErrorType.BLOCKED_TARGET, httpStatus: null });
    expect(out.diagnostics?.redirectChain).toEqual([`http://trusted.test:${port}${path}`]);
  });

  it('blocks a redirect to a non-http protocol', async () => {
    const out = await check(req('/to-ftp'));
    expect(out.errorType).toBe(CheckErrorType.BLOCKED_TARGET);
  });

  it('blocks the first hop without sending a request', async () => {
    lastRequest = undefined;
    const out = await check(req('/ok', { url: `http://127.0.0.1:${port}/ok` }), {
      guard: strictGuard,
    });
    expect(out).toMatchObject({ errorType: CheckErrorType.BLOCKED_TARGET, httpStatus: null });
    expect(lastRequest).toBeUndefined();
  });

  it('maps an unknown host to DNS', async () => {
    const out = await check(req('/ok', { url: `http://missing.test:${port}/ok` }));
    expect(out).toMatchObject({
      errorType: CheckErrorType.DNS,
      errorMessage: expect.stringContaining('missing.test'),
    });
  });

  it('maps a refused connection to CONNECTION', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const closedPort = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));

    const out = await check(req('/ok', { url: `http://app.test:${closedPort}/` }));
    expect(out).toMatchObject({
      result: CheckResult.FAILURE,
      errorType: CheckErrorType.CONNECTION,
    });
  });

  describe('body', () => {
    it('matches expectedBodyContains', async () => {
      expect((await check(req('/needle', { expectedBodyContains: 'needle' }))).result).toBe(
        CheckResult.SUCCESS,
      );
      const miss = await check(req('/needle', { expectedBodyContains: 'haystack' }));
      expect(miss).toMatchObject({
        result: CheckResult.FAILURE,
        httpStatus: 200,
        errorType: CheckErrorType.UNEXPECTED_STATUS,
        errorMessage: 'Expected body to contain "haystack"',
      });
    });

    it('only reads up to CHECK_MAX_BODY_BYTES', async () => {
      const out = await check(req('/needle-at-end', { expectedBodyContains: 'needle' }), {
        maxBodyBytes: 1024,
      });
      expect(out.errorMessage).toBe('Expected body to contain "needle"');
      expect(out.diagnostics?.bodySnippet).toHaveLength(1024);
    });

    it('stops reading a huge body at the limit, well before it ends', async () => {
      const started = Date.now();
      const out = await check(req('/huge', { expectedBodyContains: 'zzz' }), {
        maxBodyBytes: 1024,
      });
      expect(out.errorMessage).toBe('Expected body to contain "zzz"');
      expect(Date.now() - started).toBeLessThan(2000);
    });

    it('keeps the diagnostics snippet to 1 KB', async () => {
      const out = await check(req('/needle-at-end', { expectedStatus: 204 }));
      expect(out.diagnostics?.bodySnippet?.length).toBe(1024);
    });
  });

  it('caps error messages at 500 characters', async () => {
    const long = 'x'.repeat(600);
    const out = await check(req('/needle', { expectedBodyContains: long.slice(0, 200) }));
    expect(out.errorMessage!.length).toBeLessThanOrEqual(500);
  });
});
