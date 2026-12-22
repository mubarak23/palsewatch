import { request } from 'undici';
import type { CheckedTarget } from './guard';
import {
  type Agent,
  USER_AGENT,
  abortable,
  classifyError,
  discard,
  pinnedAgent,
  readLimited,
  truncate,
} from './client';

const RESPONSE_SNIPPET_BYTES = 512;
const ERROR_MAX = 500;

export interface SafePostRequest {
  url: string;
  body: string;
  headers: Record<string, string>;
  timeoutMs: number;
}

export interface SafePostResult {
  ok: boolean;
  /** HTTP status, or null when no response arrived. */
  status: number | null;
  /** Why it failed (null when ok). */
  error: string | null;
  /** The target is not allowed (private address etc.): retrying won't help. */
  blocked: boolean;
}

/**
 * POST to a user-supplied URL (alert webhooks, spec §7.5) with the same protections as
 * checks: SSRF guard, connection pinned to the validated address, one timeout for
 * everything, and **no redirects** (a 3xx is a failure). Any 2xx is success. Never throws.
 */
export async function safeHttpPost(
  req: SafePostRequest,
  guard: (url: string) => Promise<CheckedTarget>,
): Promise<SafePostResult> {
  const signal = AbortSignal.timeout(req.timeoutMs);
  let agent: Agent | undefined;
  try {
    const target = await abortable(guard(req.url), signal);
    agent = pinnedAgent(target, req.timeoutMs);
    const res = await request(target.url, {
      method: 'POST',
      headers: { 'user-agent': USER_AGENT, ...req.headers },
      body: req.body,
      dispatcher: agent,
      signal,
    });
    if (res.statusCode >= 200 && res.statusCode < 300) {
      discard(res.body);
      return { ok: true, status: res.statusCode, error: null, blocked: false };
    }
    const snippet = (await readLimited(res.body, RESPONSE_SNIPPET_BYTES).catch(() => '')).trim();
    const where =
      res.statusCode >= 300 && res.statusCode < 400 ? ' (redirects are not followed)' : '';
    return {
      ok: false,
      status: res.statusCode,
      error: truncate(`HTTP ${res.statusCode}${where}${snippet ? `: ${snippet}` : ''}`, ERROR_MAX),
      blocked: false,
    };
  } catch (err) {
    if (signal.aborted) {
      return {
        ok: false,
        status: null,
        error: `Timed out after ${req.timeoutMs} ms`,
        blocked: false,
      };
    }
    const [type, message] = classifyError(err);
    return {
      ok: false,
      status: null,
      error: truncate(message, ERROR_MAX),
      blocked: type === 'BLOCKED_TARGET',
    };
  } finally {
    void agent?.destroy().catch(() => undefined);
  }
}
