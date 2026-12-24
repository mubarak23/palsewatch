import { isIP } from 'node:net';
import { connect, type TLSSocket } from 'node:tls';
import type { CheckedTarget } from '../safe-http/guard';

export const CERT_READ_TIMEOUT_MS = 10_000;

/** The certificate could not be read (not https, connection or handshake failure, timeout). */
export class CertReadError extends Error {
  override readonly name = 'CertReadError';
}

export interface ReadCertOptions {
  /** SSRF guard: validates the URL and returns the addresses to connect to. */
  guard: (url: string) => Promise<CheckedTarget>;
  timeoutMs?: number;
}

/**
 * Expiry (`valid_to`) of the certificate served for an https URL (spec §7.4).
 *
 * The URL goes through the same SSRF guard as checks and the socket is pinned to the
 * validated address, with the original hostname as SNI. Untrusted certificates are accepted
 * on purpose (`rejectUnauthorized: false`): only the date is read, no data is sent, and an
 * expired or self-signed certificate is exactly what this should report.
 */
export async function readCertificateExpiry(url: string, opts: ReadCertOptions): Promise<Date> {
  const target = await opts.guard(url);
  if (target.url.protocol !== 'https:') throw new CertReadError('Not an https URL');
  const address = target.addresses[0];
  if (!address) throw new CertReadError('No address to connect to');

  const hostname = target.url.hostname.replace(/^\[|\]$/g, '');
  const port = Number(target.url.port || 443);
  const timeoutMs = opts.timeoutMs ?? CERT_READ_TIMEOUT_MS;

  return new Promise<Date>((resolve, reject) => {
    const socket: TLSSocket = connect({
      host: address,
      port,
      // SNI must be a hostname; RFC 6066 forbids IP literals.
      servername: isIP(hostname) ? undefined : hostname,
      rejectUnauthorized: false,
    });
    const timer = setTimeout(
      () => done(new CertReadError(`TLS handshake timed out after ${timeoutMs} ms`)),
      timeoutMs,
    );
    function done(err: Error | null, value?: Date) {
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(value!);
    }

    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      const expires = cert?.valid_to ? new Date(cert.valid_to) : null;
      if (!expires || Number.isNaN(expires.getTime())) {
        done(new CertReadError('The server sent no certificate'));
      } else {
        done(null, expires);
      }
    });
    socket.once('error', (err: Error) => done(new CertReadError(`TLS error: ${err.message}`)));
  });
}
