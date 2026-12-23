import { isIP, type LookupFunction } from 'node:net';
import {
  type CheckDiagnostics,
  CheckErrorType,
  CheckResult,
  FORBIDDEN_MONITOR_HEADERS,
  methodHasBody,
  type MonitorMethod,
} from '@pulsewatch/shared';
import { Agent, request } from 'undici';

export type { Agent };
import { BlockedTargetError, type CheckedTarget, TargetResolutionError } from './guard';

/**
 * Safe HTTP client for monitor checks (spec §8). Every outbound request to a user-supplied
 * URL goes through here:
 *   - each hop (first URL and every redirect) passes the SSRF guard;
 *   - the TCP connection is pinned to the address the guard validated (no DNS rebinding);
 *   - redirects are followed manually, up to `maxRedirects`;
 *   - one timeout covers the whole chain, body included;
 *   - at most `maxBodyBytes` of the body is read, and only when needed.
 * It never throws: every outcome, including blocked targets, is a CheckOutcome.
 */

export const USER_AGENT = 'PulseWatch/1.0 (+https://pulsewatch.dev)';
const SNIPPET_BYTES = 1024;
const ERROR_MESSAGE_MAX = 500;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
/** Response headers worth keeping in failure diagnostics. */
const DIAGNOSTIC_HEADERS = [
  'content-type',
  'content-length',
  'server',
  'location',
  'retry-after',
  'cache-control',
  'date',
  'via',
  'x-request-id',
  'cf-ray',
];

export interface CheckRequest {
  url: string;
  method: MonitorMethod;
  timeoutMs: number;
  expectedStatus: number;
  expectedBodyContains: string | null;
  /** Sent with POST (and re-sent on a 307/308); ignored for GET and HEAD. */
  requestBody?: string | null;
  headers: Record<string, string>;
}

export interface SafeHttpOptions {
  /** SSRF guard applied to every hop (see guard.ts / TargetGuardService). */
  guard: (url: string) => Promise<CheckedTarget>;
  maxRedirects: number;
  maxBodyBytes: number;
}

export interface CheckOutcome {
  result: CheckResult;
  httpStatus: number | null;
  responseTimeMs: number;
  errorType: CheckErrorType | null;
  errorMessage: string | null;
  diagnostics?: CheckDiagnostics;
}

/** Thrown inside the loop to end the check with a specific failure. */
class CheckFailure extends Error {
  constructor(
    readonly errorType: CheckErrorType,
    message: string,
  ) {
    super(message);
  }
}

export async function safeHttpCheck(
  req: CheckRequest,
  opts: SafeHttpOptions,
): Promise<CheckOutcome> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const signal = AbortSignal.timeout(req.timeoutMs);
  const followRedirects = req.expectedStatus < 300 || req.expectedStatus > 399;

  const redirectChain: string[] = [];
  let resolvedIp: string | undefined;
  let url = req.url;
  let method: MonitorMethod = req.method;
  let requestBody: string | null = methodHasBody(method) ? (req.requestBody ?? '') : null;
  let agent: Agent | undefined;

  const fail = (
    errorType: CheckErrorType,
    message: string,
    extra: {
      httpStatus?: number | null;
      responseTimeMs?: number;
      diagnostics?: Partial<CheckDiagnostics>;
    } = {},
  ): CheckOutcome => ({
    result: CheckResult.FAILURE,
    httpStatus: extra.httpStatus ?? null,
    responseTimeMs: extra.responseTimeMs ?? elapsed(),
    errorType,
    errorMessage: truncate(message, ERROR_MESSAGE_MAX),
    diagnostics: { resolvedIp, redirectChain: [...redirectChain], ...extra.diagnostics },
  });

  try {
    for (let hop = 0; ; hop++) {
      const target = await abortable(opts.guard(url), signal);
      resolvedIp = target.addresses[0];
      await agent?.destroy();
      agent = pinnedAgent(target, req.timeoutMs);

      const res = await request(target.url, {
        method,
        headers: buildHeaders(req.headers, requestBody),
        body: requestBody ?? undefined,
        dispatcher: agent,
        signal,
      });

      const location = res.headers.location;
      if (
        followRedirects &&
        REDIRECT_STATUSES.has(res.statusCode) &&
        typeof location === 'string'
      ) {
        discard(res.body);
        redirectChain.push(url);
        if (hop >= opts.maxRedirects) {
          throw new CheckFailure(
            CheckErrorType.TOO_MANY_REDIRECTS,
            `Stopped after ${opts.maxRedirects} redirects`,
          );
        }
        url = new URL(location, target.url).toString();
        // Fetch rules: a 303, or a POST's 301/302, becomes a GET without the body;
        // 307/308 repeat the same method and body.
        if (
          res.statusCode === 303 ||
          ((res.statusCode === 301 || res.statusCode === 302) && method === 'POST')
        ) {
          method = 'GET';
          requestBody = null;
        }
        continue;
      }

      // Response time = time to the final response's headers (redirects included).
      const responseTimeMs = elapsed();
      const statusOk = res.statusCode === req.expectedStatus;
      const needBody = method !== 'HEAD' && (!statusOk || req.expectedBodyContains !== null);
      const body = needBody ? await readLimited(res.body, opts.maxBodyBytes) : '';
      if (!needBody) discard(res.body);

      const diagnostics = (): Partial<CheckDiagnostics> => ({
        responseHeaders: pickHeaders(res.headers),
        bodySnippet: body ? sliceBytes(body, SNIPPET_BYTES) : undefined,
      });

      if (!statusOk) {
        return fail(
          CheckErrorType.UNEXPECTED_STATUS,
          `Expected ${req.expectedStatus}, got ${res.statusCode}`,
          { httpStatus: res.statusCode, responseTimeMs, diagnostics: diagnostics() },
        );
      }
      if (req.expectedBodyContains !== null && !bodyContains(body, req.expectedBodyContains)) {
        return fail(
          CheckErrorType.UNEXPECTED_STATUS,
          `Expected body to contain "${req.expectedBodyContains}"`,
          { httpStatus: res.statusCode, responseTimeMs, diagnostics: diagnostics() },
        );
      }
      return {
        result: CheckResult.SUCCESS,
        httpStatus: res.statusCode,
        responseTimeMs,
        errorType: null,
        errorMessage: null,
      };
    }
  } catch (err) {
    if (err instanceof CheckFailure) return fail(err.errorType, err.message);
    if (signal.aborted) {
      return fail(CheckErrorType.TIMEOUT, `Request timed out after ${req.timeoutMs} ms`);
    }
    const [errorType, message] = classifyError(err);
    return fail(errorType, message);
  } finally {
    void agent?.destroy().catch(() => undefined);
  }
}

/** A one-off undici Agent whose DNS lookup always answers with the validated address. */
export function pinnedAgent(target: CheckedTarget, timeoutMs: number): Agent {
  const address = target.addresses[0]!;
  const family = isIP(address) === 6 ? 6 : 4;
  const lookup: LookupFunction = (_hostname, options, callback) => {
    if (options.all) {
      (callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [
        { address, family },
      ]);
    } else {
      callback(null, address, family);
    }
  };
  return new Agent({
    connect: { lookup, timeout: timeoutMs },
    headersTimeout: timeoutMs,
    bodyTimeout: timeoutMs,
    pipelining: 0,
  });
}

/**
 * User headers minus Host/Content-Length, plus our User-Agent (users may override it).
 * With a body and no user Content-Type: JSON if the body parses as JSON, else plain text.
 */
function buildHeaders(user: Record<string, string>, body: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'user-agent': USER_AGENT, accept: '*/*' };
  for (const [name, value] of Object.entries(user)) {
    const lower = name.toLowerCase();
    if ((FORBIDDEN_MONITOR_HEADERS as readonly string[]).includes(lower)) continue;
    headers[lower] = value;
  }
  if (body && !headers['content-type']) headers['content-type'] = defaultContentType(body);
  return headers;
}

export function defaultContentType(body: string): string {
  try {
    JSON.parse(body);
    return 'application/json';
  } catch {
    return 'text/plain; charset=utf-8';
  }
}

/** Reads at most `limit` bytes, then stops the stream. */
type Body = AsyncIterable<Buffer> & {
  destroy(): unknown;
  on(event: 'error', listener: () => void): unknown;
};

/** Drops an unread body. undici emits an abort error on destroy, so swallow it. */
export function discard(body: Body): void {
  body.on('error', () => undefined);
  body.destroy();
}

/** Whitespace and quote marks, ignored by the loose body match. */
const LOOSE_IGNORED = /[\s"'`]/g;

/**
 * Whether the response body contains the expected text. Tries an exact (case-sensitive)
 * substring first, then the same comparison with whitespace and quote marks removed from
 * both sides, so `success:true` and `"success": true` both match `{"success":true}`.
 * Letters, digits and other punctuation must still match exactly.
 */
export function bodyContains(body: string, expected: string): boolean {
  if (body.includes(expected)) return true;
  const needle = expected.replace(LOOSE_IGNORED, '');
  return needle.length > 0 && body.replace(LOOSE_IGNORED, '').includes(needle);
}

export async function readLimited(body: Body, limit: number) {
  body.on('error', () => undefined); // errors still reject the for-await below
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    const take = Math.min(chunk.length, limit - size);
    chunks.push(chunk.subarray(0, take));
    size += take;
    if (size >= limit) break;
  }
  discard(body);
  return Buffer.concat(chunks).toString('utf8');
}

function pickHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of DIAGNOSTIC_HEADERS) {
    const v = headers[name];
    if (v !== undefined) out[name] = Array.isArray(v) ? v.join(', ') : v;
  }
  return out;
}

/** Maps network/TLS errors to CheckErrorType (spec §8.2). */
export function classifyError(err: unknown): [CheckErrorType, string] {
  if (err instanceof BlockedTargetError) {
    return [CheckErrorType.BLOCKED_TARGET, 'Target address is not allowed'];
  }
  if (err instanceof TargetResolutionError) return [CheckErrorType.DNS, err.message];

  const e = err as {
    name?: string;
    code?: string;
    message?: string;
    cause?: { code?: string; message?: string };
  };
  const code = e.code && e.code !== 'UND_ERR_SOCKET' ? e.code : (e.cause?.code ?? e.code ?? '');
  const message = e.cause?.message ?? e.message ?? 'Unknown error';

  if (e.name === 'AbortError' || e.name === 'TimeoutError' || /TIMEOUT/.test(code)) {
    return [CheckErrorType.TIMEOUT, 'Request timed out'];
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return [CheckErrorType.DNS, message];
  if (
    code.startsWith('ERR_TLS') ||
    code.startsWith('ERR_SSL') ||
    code.startsWith('CERT_') ||
    code.startsWith('UNABLE_TO_VERIFY') ||
    code.includes('SELF_SIGNED') ||
    code === 'HOSTNAME_MISMATCH'
  ) {
    return [CheckErrorType.TLS, message];
  }
  if (
    [
      'ECONNREFUSED',
      'ECONNRESET',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'EPIPE',
      'UND_ERR_SOCKET',
    ].includes(code)
  ) {
    return [CheckErrorType.CONNECTION, message];
  }
  return [CheckErrorType.UNKNOWN, message];
}

/** Rejects when `signal` aborts (DNS lookups can't be cancelled, so race them). */
export function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

export const truncate = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s;

/** First `maxBytes` of a string, cut on a byte boundary (snippets are ≤ 1 KB). */
function sliceBytes(s: string, maxBytes: number): string {
  const buf = Buffer.from(s, 'utf8');
  return buf.length <= maxBytes ? s : buf.subarray(0, maxBytes).toString('utf8');
}
