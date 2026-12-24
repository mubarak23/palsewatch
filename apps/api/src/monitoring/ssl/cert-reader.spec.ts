import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createTcpServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createSecureContext,
  createServer as createTlsServer,
  type Server as TlsServer,
} from 'node:tls';
import { BlockedTargetError, type CheckedTarget } from '../safe-http/guard';
import { CertReadError, readCertificateExpiry } from './cert-reader';

/**
 * A throwaway self-signed certificate made with openssl while the test runs, so no private
 * key is committed. Skipped where openssl is missing.
 */
function makeCert(): { key: Buffer; cert: Buffer } | null {
  const dir = mkdtempSync(join(tmpdir(), 'pw-cert-'));
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '30',
        '-subj',
        '/CN=localhost',
        '-keyout',
        join(dir, 'key.pem'),
        '-out',
        join(dir, 'cert.pem'),
      ],
      { stdio: 'ignore' },
    );
    return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const pair = makeCert();
const describeTls = pair ? describe : describe.skip;

/** Guard stand-in: "validates" any name and pins it to loopback. */
const loopbackGuard = async (url: string): Promise<CheckedTarget> => ({
  url: new URL(url),
  addresses: ['127.0.0.1'],
});

const listen = (server: Server | TlsServer) =>
  new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
  );

describeTls('readCertificateExpiry (local TLS server)', () => {
  let server: TlsServer;
  let port: number;
  /** SNI names seen during handshakes (SNICallback only runs when the client sends one). */
  let servernames: string[] = [];

  beforeAll(async () => {
    const context = createSecureContext({ key: pair!.key, cert: pair!.cert });
    server = createTlsServer(
      {
        key: pair!.key,
        cert: pair!.cert,
        SNICallback: (name, cb) => {
          servernames.push(name);
          cb(null, context);
        },
      },
      (socket) => socket.end(),
    );
    port = await listen(server);
  });
  beforeEach(() => {
    servernames = [];
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('reads valid_to of a self-signed certificate, sending the hostname as SNI', async () => {
    const before = Date.now();
    const expires = await readCertificateExpiry(`https://status.example.com:${port}/health`, {
      guard: loopbackGuard,
    });
    const days = (expires.getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThan(31);
    expect(servernames).toEqual(['status.example.com']);
  });

  it('sends no SNI for an IP address', async () => {
    await readCertificateExpiry(`https://127.0.0.1:${port}/`, { guard: loopbackGuard });
    expect(servernames).toEqual([]);
  });
});

describe('readCertificateExpiry (failures)', () => {
  it('passes guard rejections through', async () => {
    const guard = async () => {
      throw new BlockedTargetError('private address');
    };
    await expect(readCertificateExpiry('https://10.0.0.1/', { guard })).rejects.toBeInstanceOf(
      BlockedTargetError,
    );
  });

  it('rejects http URLs', async () => {
    await expect(
      readCertificateExpiry('http://example.com/', { guard: loopbackGuard }),
    ).rejects.toThrow('Not an https URL');
  });

  it('reports a refused connection', async () => {
    const tcp = createTcpServer();
    const port = await listen(tcp);
    await new Promise<void>((r) => tcp.close(() => r())); // nothing listens now
    await expect(
      readCertificateExpiry(`https://example.com:${port}/`, { guard: loopbackGuard }),
    ).rejects.toThrow(CertReadError);
  });

  it('times out when the server never completes the handshake', async () => {
    const sockets: import('node:net').Socket[] = [];
    const tcp = createTcpServer((s) => sockets.push(s)); // accepts, never answers
    const port = await listen(tcp);
    try {
      await expect(
        readCertificateExpiry(`https://example.com:${port}/`, {
          guard: loopbackGuard,
          timeoutMs: 200,
        }),
      ).rejects.toThrow('TLS handshake timed out after 200 ms');
    } finally {
      sockets.forEach((s) => s.destroy());
      await new Promise<void>((r) => tcp.close(() => r()));
    }
  });
});
