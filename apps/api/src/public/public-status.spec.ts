import { MonitorStatus } from '@pulsewatch/shared';
import { isValidSlug, overallStatus } from './public-status.service';

const { UP, DOWN, PAUSED, PENDING } = MonitorStatus;

describe('overallStatus', () => {
  it.each([
    [[], 'OPERATIONAL'],
    [[UP, UP], 'OPERATIONAL'],
    [[UP, PENDING], 'OPERATIONAL'],
    [[PAUSED], 'OPERATIONAL'],
    [[UP, DOWN], 'DEGRADED'],
    [[DOWN, PENDING], 'DEGRADED'],
    [[DOWN, DOWN], 'OUTAGE'],
    [[DOWN, PAUSED], 'OUTAGE'],
  ] as const)('%j → %s', (statuses, expected) => {
    expect(overallStatus([...statuses])).toBe(expected);
  });
});

describe('isValidSlug', () => {
  it.each(['acme-ab12', 'workspace-0000', 'a', 'a'.repeat(60)])('accepts %s', (slug) => {
    expect(isValidSlug(slug)).toBe(true);
  });

  it.each(['', 'Acme-ab12', 'acme_ab12', '-acme', 'acme-', 'a--b', 'a b', '../x', 'a'.repeat(61)])(
    'rejects %j',
    (slug) => {
      expect(isValidSlug(slug)).toBe(false);
    },
  );
});
