import { type MonitorDto, MonitorStatus } from '@pulsewatch/shared';
import { screen } from '@testing-library/react';
import { vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { MonitorHeader } from './monitor-header';
import { SslBadge, sslBadgeState } from './ssl-badge';

vi.mock('next/navigation', () => import('@/test/next-navigation'));

const NOW = Date.parse('2026-12-24T12:00:00Z');
const inDays = (d: number) => new Date(NOW + d * 86_400_000 + 3_600_000).toISOString();

describe('sslBadgeState', () => {
  it.each([
    [null, 'unknown', 'SSL not checked yet'],
    [inDays(90), 'ok', 'SSL 90 days left'],
    [inDays(14), 'ok', 'SSL 14 days left'],
    [inDays(13), 'warn', 'SSL 13 days left'],
    [inDays(7), 'warn', 'SSL 7 days left'],
    [inDays(6), 'bad', 'SSL 6 days left'],
    [inDays(1), 'bad', 'SSL 1 day left'],
    [inDays(0), 'bad', 'SSL expires today'],
    [inDays(-2), 'bad', 'SSL expired'],
  ])('%s → %s "%s"', (expiresAt, tone, label) => {
    expect(sslBadgeState(expiresAt, NOW)).toEqual({ tone, label });
  });
});

describe('SslBadge', () => {
  it('renders nothing for http monitors', () => {
    renderWithProviders(<SslBadge url="http://example.com" expiresAt={inDays(3)} now={NOW} />);
    expect(screen.queryByText(/SSL/)).not.toBeInTheDocument();
  });

  it('is red close to expiry and amber within 14 days', () => {
    renderWithProviders(
      <>
        <SslBadge url="https://a.example.com" expiresAt={inDays(3)} now={NOW} />
        <SslBadge url="https://b.example.com" expiresAt={inDays(10)} now={NOW} />
      </>,
    );
    expect(screen.getByText('SSL 3 days left')).toHaveClass('text-status-down');
    expect(screen.getByText('SSL 10 days left')).toHaveClass('text-status-pending');
  });
});

describe('MonitorHeader', () => {
  const monitor: MonitorDto = {
    id: 'm1',
    name: 'Payment API',
    url: 'https://payments.example.com/health',
    method: 'GET',
    intervalSeconds: 60,
    timeoutMs: 10000,
    expectedStatus: 200,
    expectedBodyContains: null,
    requestBody: null,
    headers: {},
    alertsEnabled: true,
    showOnStatusPage: true,
    status: MonitorStatus.UP,
    responseTimeMs: 120,
    httpStatus: 200,
    uptimePercentage: 100,
    lastCheckedAt: null,
    sslExpiresAt: new Date(Date.now() + 30 * 86_400_000 + 3_600_000).toISOString(),
    openIncidentId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  it('shows the certificate expiry next to the other chips', () => {
    renderWithProviders(<MonitorHeader monitor={monitor} />);
    expect(screen.getByText('SSL 30 days left')).toBeInTheDocument();
  });
});
