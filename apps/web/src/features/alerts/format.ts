import { type AlertChannelDto, AlertChannelType, AlertEvent } from '@pulsewatch/shared';

export const EVENT_LABELS: Record<AlertEvent, string> = {
  [AlertEvent.MONITOR_DOWN]: 'Monitor down',
  [AlertEvent.MONITOR_RECOVERED]: 'Monitor recovered',
  [AlertEvent.SSL_EXPIRING]: 'SSL expiring',
};

/**
 * What a card shows as the destination. Webhook URLs often embed secrets (tokens in the
 * path or query), so only the host is shown: `hooks.slack.com/…`.
 */
export function maskDestination(channel: Pick<AlertChannelDto, 'type' | 'destination'>): string {
  if (channel.type === AlertChannelType.EMAIL) return channel.destination;
  try {
    const url = new URL(channel.destination);
    const rest = url.pathname !== '/' || url.search ? '/…' : '';
    return `${url.host}${rest}`;
  } catch {
    return '…';
  }
}
