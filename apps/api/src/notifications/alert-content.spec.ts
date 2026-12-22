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
