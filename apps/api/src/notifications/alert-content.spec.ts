import { createHmac } from 'node:crypto';
import { AlertEvent } from '@pulsewatch/shared';
import {
  type AlertContext,
  emailContent,
  signBody,
  testContext,
  webhookPayload,
} from './alert-content';

const ctx = (over: Partial<AlertContext> = {}): AlertContext => ({
  event: AlertEvent.MONITOR_DOWN,
  isTest: false,
  deliveryId: 'd1',
  timestamp: new Date('2026-12-01T12:02:00Z'),
  monitor: { id: 'm1', name: 'Payment <API>', url: 'https://payments.example.com/health' },
  incident: {
    id: 'i1',
    title: 'Payment <API> is down',
    startedAt: new Date('2026-12-01T12:00:00Z'),
    resolvedAt: null,
    durationSeconds: null,
    cause: 'Expected 200, got 503',
  },
  ...over,
});

describe('webhookPayload', () => {
  it('matches the spec §7.5 shape', () => {
    expect(webhookPayload(ctx())).toEqual({
      event: 'MONITOR_DOWN',
      timestamp: '2026-12-01T12:02:00.000Z',
      monitor: { id: 'm1', name: 'Payment <API>', url: 'https://payments.example.com/health' },
      incident: {
        id: 'i1',
        title: 'Payment <API> is down',
        startedAt: '2026-12-01T12:00:00.000Z',
        resolvedAt: null,
        durationSeconds: null,
        cause: 'Expected 200, got 503',
      },
    });
  });

  it('marks test sends with test: true and sample data', () => {
    const payload = webhookPayload(testContext('d1', AlertEvent.MONITOR_RECOVERED, new Date()));
    expect(payload).toMatchObject({
      event: 'MONITOR_RECOVERED',
      test: true,
      monitor: { name: 'Example monitor' },
      incident: { durationSeconds: 300 },
    });
  });
});

describe('signBody', () => {
  it('is sha256=<hex HMAC of the exact body>, verifiable by a receiver', () => {
    const body = JSON.stringify(webhookPayload(ctx()));
    const expected = createHmac('sha256', 'secret').update(body).digest('hex');
    expect(signBody(body, 'secret')).toBe(`sha256=${expected}`);
    expect(signBody(`${body} `, 'secret')).not.toBe(`sha256=${expected}`);
  });
});

describe('emailContent', () => {
  it('down: red subject, details, escaped HTML and a link to the incident', () => {
    const { subject, html, text } = emailContent(ctx(), 'http://localhost:3000/');
    expect(subject).toBe('🔴 [PulseWatch] Payment <API> is DOWN');
    expect(html).toContain('Payment &lt;API&gt;');
    expect(html).not.toContain('<API>');
    expect(html).toContain('href="http://localhost:3000/incidents/i1"');
    expect(text).toContain('Cause: Expected 200, got 503');
    expect(text).toContain('View the incident: http://localhost:3000/incidents/i1');
  });

  it('recovered: green subject with the duration', () => {
    const { subject, text } = emailContent(
      ctx({
        event: AlertEvent.MONITOR_RECOVERED,
        incident: {
          ...ctx().incident!,
          resolvedAt: new Date('2026-12-01T14:14:00Z'),
          durationSeconds: 8040,
        },
      }),
      'http://localhost:3000',
    );
    expect(subject).toBe('🟢 [PulseWatch] Payment <API> has RECOVERED');
    expect(text).toContain('Duration: 2h 14m');
  });

  it('test sends say so and link nowhere', () => {
    const { subject, text, html } = emailContent(
      testContext('d1', AlertEvent.MONITOR_DOWN, new Date()),
      'http://localhost:3000',
    );
    expect(subject).toBe('🔴 [PulseWatch test] Example monitor is DOWN');
    expect(text).toContain('This is a test notification');
    expect(html).not.toContain('/incidents/');
  });
});

describe('SSL_EXPIRING content', () => {
  const sslCtx = (daysLeft: number, over: Partial<AlertContext> = {}): AlertContext =>
    ctx({
      event: AlertEvent.SSL_EXPIRING,
      incident: null,
      ssl: { expiresAt: new Date('2026-12-31T23:59:59Z'), daysLeft },
      ...over,
    });

  it('webhook: incident null plus an ssl object', () => {
    expect(webhookPayload(sslCtx(7))).toEqual({
      event: 'SSL_EXPIRING',
      timestamp: '2026-12-01T12:02:00.000Z',
      monitor: { id: 'm1', name: 'Payment <API>', url: 'https://payments.example.com/health' },
      incident: null,
      ssl: { expiresAt: '2026-12-31T23:59:59.000Z', daysLeft: 7 },
    });
  });

  it('incident webhooks have no ssl key', () => {
    expect(webhookPayload(ctx())).not.toHaveProperty('ssl');
  });

  it.each([
    [14, 'expires in 14 days'],
    [1, 'expires in 1 day'],
    [0, 'expires today'],
    [-2, 'has expired'],
  ])('email subject for %i days left: %s', (days, phrase) => {
    expect(emailContent(sslCtx(days), 'http://localhost:3000').subject).toBe(
      `🟡 [PulseWatch] Payment <API>: SSL certificate ${phrase}`,
    );
  });

  it('email: expiry details and a link to the monitor', () => {
    const { html, text } = emailContent(sslCtx(7), 'http://localhost:3000/');
    expect(text).toContain('Certificate expires: Thu, 31 Dec 2026 23:59:59 GMT');
    expect(text).toContain('Days left: 7');
    expect(text).toContain('View the monitor: http://localhost:3000/monitors/m1');
    expect(html).toContain('href="http://localhost:3000/monitors/m1"');
    expect(text).not.toContain('Cause');
  });

  it('test sends use a sample certificate, not a sample incident', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const t = testContext('d1', AlertEvent.SSL_EXPIRING, now);
    expect(t).toMatchObject({ isTest: true, incident: null, ssl: { daysLeft: 7 } });
    const { subject, text } = emailContent(t, 'http://localhost:3000');
    expect(subject).toBe('🟡 [PulseWatch test] Example monitor: SSL certificate expires in 7 days');
    expect(text).not.toContain('View the monitor');
  });
});
