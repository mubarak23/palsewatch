import { createHmac } from 'node:crypto';
import { AlertEvent } from '@pulsewatch/shared';

/** What an alert is about. Test sends use sample data (`isTest`). */
export interface AlertContext {
  event: AlertEvent;
  isTest: boolean;
  deliveryId: string;
  timestamp: Date;
  monitor: { id: string; name: string; url: string };
  incident: {
    id: string;
    title: string;
    startedAt: Date;
    resolvedAt: Date | null;
    durationSeconds: number | null;
    cause: string;
  } | null;
  /** SSL_EXPIRING only: the certificate's expiry and whole days left (negative = expired). */
  ssl?: { expiresAt: Date; daysLeft: number } | null;
}

const DAY_MS = 86_400_000;

/** Sample monitor and incident for test sends. */
export function testContext(deliveryId: string, event: AlertEvent, now: Date): AlertContext {
  const monitor = { id: 'test', name: 'Example monitor', url: 'https://example.com/health' };
  if (event === AlertEvent.SSL_EXPIRING) {
    return {
      event,
      isTest: true,
      deliveryId,
      timestamp: now,
      monitor,
      incident: null,
      ssl: { expiresAt: new Date(now.getTime() + 7 * DAY_MS), daysLeft: 7 },
    };
  }
  const startedAt = new Date(now.getTime() - 5 * 60_000);
  return {
    event,
    isTest: true,
    deliveryId,
    timestamp: now,
    monitor,
    incident: {
      id: 'test',
      title: 'Example monitor is down',
      startedAt,
      resolvedAt: event === AlertEvent.MONITOR_RECOVERED ? now : null,
      durationSeconds: event === AlertEvent.MONITOR_RECOVERED ? 300 : null,
      cause: 'This is a test notification from PulseWatch',
    },
  };
}

/**
 * Webhook JSON (spec §7.5); `test: true` marks test sends. SSL_EXPIRING has `incident: null`
 * and an extra `ssl` object.
 */
export function webhookPayload(ctx: AlertContext): Record<string, unknown> {
  return {
    event: ctx.event,
    timestamp: ctx.timestamp.toISOString(),
    ...(ctx.isTest && { test: true }),
    monitor: ctx.monitor,
    incident: ctx.incident && {
      id: ctx.incident.id,
      title: ctx.incident.title,
      startedAt: ctx.incident.startedAt.toISOString(),
      resolvedAt: ctx.incident.resolvedAt?.toISOString() ?? null,
      durationSeconds: ctx.incident.durationSeconds,
      cause: ctx.incident.cause,
    },
    ...(ctx.ssl && {
      ssl: { expiresAt: ctx.ssl.expiresAt.toISOString(), daysLeft: ctx.ssl.daysLeft },
    }),
  };
}

/** "expires in 7 days", "expires in 1 day", "expires today", "has expired". */
export function sslExpiryPhrase(daysLeft: number): string {
  if (daysLeft < 0) return 'has expired';
  if (daysLeft === 0) return 'expires today';
  return `expires in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`;
}

/** `sha256=<hex HMAC-SHA256 of the exact body bytes>` (spec §7.5). */
export const signBody = (body: string, secret: string) =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

function formatDuration(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s}s` : `${s}s`;
}

/** Subject, HTML and text for an alert email (spec §7.5). */
export function emailContent(
  ctx: AlertContext,
  appUrl: string,
): { subject: string; html: string; text: string } {
  const down = ctx.event === AlertEvent.MONITOR_DOWN;
  const prefix = ctx.isTest ? '[PulseWatch test]' : '[PulseWatch]';
  const subject = down
    ? `🔴 ${prefix} ${ctx.monitor.name} is DOWN`
    : ctx.event === AlertEvent.MONITOR_RECOVERED
      ? `🟢 ${prefix} ${ctx.monitor.name} has RECOVERED`
      : `🟡 ${prefix} ${ctx.monitor.name}: SSL certificate ${
          ctx.ssl ? sslExpiryPhrase(ctx.ssl.daysLeft) : 'expiring'
        }`;

  const base = appUrl.replace(/\/$/, '');
  const i = ctx.incident;
  const link = ctx.isTest
    ? null
    : i
      ? { href: `${base}/incidents/${i.id}`, label: 'View the incident' }
      : ctx.ssl
        ? { href: `${base}/monitors/${ctx.monitor.id}`, label: 'View the monitor' }
        : null;
  const rows: [string, string][] = [
    ['Monitor', ctx.monitor.name],
    ['URL', ctx.monitor.url],
    ...(ctx.ssl
      ? ([
          ['Certificate expires', ctx.ssl.expiresAt.toUTCString()],
          ['Days left', String(Math.max(ctx.ssl.daysLeft, 0))],
        ] as [string, string][])
      : []),
    ...(i
      ? ([
          ['Cause', i.cause],
          ['Started', i.startedAt.toUTCString()],
          ...(i.resolvedAt
            ? ([['Resolved', i.resolvedAt.toUTCString()]] as [string, string][])
            : []),
          ...(i.durationSeconds !== null
            ? ([['Duration', formatDuration(i.durationSeconds)]] as [string, string][])
            : []),
        ] as [string, string][])
      : []),
  ];

  const text = [
    subject,
    '',
    ...(ctx.isTest ? ['This is a test notification; no monitor is affected.', ''] : []),
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(link ? ['', `${link.label}: ${link.href}`] : []),
  ].join('\n');

  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#111">
<h2 style="margin:0 0 12px">${escapeHtml(subject)}</h2>
${ctx.isTest ? '<p>This is a test notification; no monitor is affected.</p>' : ''}
<table cellpadding="4" style="border-collapse:collapse">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="color:#666;padding-right:16px">${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`,
    )
    .join('')}</table>
${link ? `<p><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></p>` : ''}
</body></html>`;

  return { subject, html, text };
}
