import {
  type IncidentListItemDto,
  IncidentStatus,
  type MonitorDto,
  type UserDto,
} from '@pulsewatch/shared';
import { db } from './db';
import { DAY, type IncidentRecord, type MonitorRecord, type UserRecord } from './fixtures';
import { inWindow, uptimeOf } from './utils';

export function toUserDto({ id, name, email }: UserRecord): UserDto {
  return { id, name, email };
}

export function currentUser(): UserRecord | undefined {
  const { users, currentUserId } = db.current;
  return users.find((u) => u.id === currentUserId);
}

export function toMonitorDto(m: MonitorRecord, now = Date.now()): MonitorDto {
  const checks = db.current.checks.get(m.id) ?? [];
  const latest = checks[0];
  const open = db.current.incidents.find(
    (i) => i.monitorId === m.id && i.status === IncidentStatus.OPEN,
  );
  return {
    ...m,
    responseTimeMs: latest?.responseTimeMs ?? null,
    httpStatus: latest?.httpStatus ?? null,
    uptimePercentage: uptimeOf(inWindow(checks, now - DAY)),
    lastCheckedAt: latest?.checkedAt ?? null,
    openIncidentId: open?.id ?? null,
  };
}

export function toIncidentItem(i: IncidentRecord): IncidentListItemDto {
  const m = db.current.monitors.find((x) => x.id === i.monitorId);
  const { monitorId: _monitorId, ...rest } = i;
  return {
    ...rest,
    monitor: { id: i.monitorId, name: m?.name ?? 'Deleted monitor', url: m?.url ?? '' },
  };
}

/**
 * Mock of the SSRF pre-check (spec §8): rejects hosts that are obviously private.
 * The real guard resolves DNS; this only inspects the literal host.
 */
export function isBlockedTarget(rawUrl: string): boolean {
  let host: string;
  try {
    host = new URL(rawUrl).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal'))
    return true;
  if (host === '::1' || host === '0.0.0.0' || /^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (/^\d+$/.test(host)) return true; // decimal IP form, e.g. 2130706433
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}
