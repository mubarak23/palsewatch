import { Injectable, Logger } from '@nestjs/common';
import { getEnv } from '../config/env';
import { safeHttpPost } from '../monitoring/safe-http/post';
import { TargetGuardService } from '../monitoring/safe-http/target-guard.service';
import { type AlertContext, emailContent, signBody, webhookPayload } from './alert-content';

export interface SendResult {
  ok: boolean;
  status: number | null;
  error: string | null;
  /** Retrying won't help (blocked target, rejected address): fail now. */
  permanent: boolean;
}

const WEBHOOK_TIMEOUT_MS = 5000; // spec §7.5
const RESEND_TIMEOUT_MS = 10_000;
const RESEND_URL = 'https://api.resend.com/emails';

/** Webhook: signed JSON POST through the safe HTTP client (no redirects, 5 s timeout). */
@Injectable()
export class WebhookSender {
  private readonly secret = getEnv().WEBHOOK_SIGNING_SECRET;

  constructor(private readonly guard: TargetGuardService) {}

  async send(url: string, ctx: AlertContext): Promise<SendResult> {
    const body = JSON.stringify(webhookPayload(ctx));
    const res = await safeHttpPost(
      {
        url,
        body,
        timeoutMs: WEBHOOK_TIMEOUT_MS,
        headers: {
          'content-type': 'application/json',
          'x-pulsewatch-event': ctx.event,
          'x-pulsewatch-delivery': ctx.deliveryId,
          'x-pulsewatch-signature': signBody(body, this.secret),
        },
      },
      (u) => this.guard.check(u),
    );
    return { ok: res.ok, status: res.status, error: res.error, permanent: res.blocked };
  }
}

/** Email through Resend, or logged to the console when RESEND_API_KEY is not set. */
@Injectable()
export class EmailSender {
  private readonly logger = new Logger(EmailSender.name);
  private readonly env = getEnv();

  async send(to: string, ctx: AlertContext): Promise<SendResult> {
    const { subject, html, text } = emailContent(ctx, this.env.NEXT_PUBLIC_APP_URL);
    if (!this.env.RESEND_API_KEY) {
      this.logger.log({ to, subject, text }, `Email (console transport): ${subject}`);
      return { ok: true, status: null, error: null, permanent: false };
    }
    try {
      const res = await fetch(RESEND_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.env.RESEND_API_KEY}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ from: this.env.ALERT_FROM_EMAIL, to: [to], subject, html, text }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      });
      if (res.ok) return { ok: true, status: res.status, error: null, permanent: false };
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      return {
        ok: false,
        status: res.status,
        error: `Resend HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
        // 4xx other than rate limiting: a bad address or key; retrying won't fix it.
        permanent: res.status >= 400 && res.status < 500 && res.status !== 429,
      };
    } catch (err) {
      return {
        ok: false,
        status: null,
        error: `Resend request failed: ${err instanceof Error ? err.message : String(err)}`,
        permanent: false,
      };
    }
  }
}
