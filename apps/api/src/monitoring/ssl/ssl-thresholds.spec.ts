import { planSslAlert, sslDaysLeft, sslThreshold } from './ssl-thresholds';

const DAY = 86_400_000;
const NOW = new Date('2026-12-24T12:00:00Z');
const inDays = (d: number) => new Date(NOW.getTime() + d * DAY);

describe('sslDaysLeft', () => {
  it('counts whole days, rounding down', () => {
    expect(sslDaysLeft(inDays(14), NOW)).toBe(14);
    expect(sslDaysLeft(inDays(13.99), NOW)).toBe(13);
    expect(sslDaysLeft(inDays(0.5), NOW)).toBe(0);
    expect(sslDaysLeft(inDays(-0.5), NOW)).toBe(-1);
  });
});

describe('sslThreshold', () => {
  it.each([
    [30, null],
    [15, null],
    [14, 14],
    [8, 14],
    [7, 7],
    [2, 7],
    [1, 1],
    [0, 1],
    [-5, 1],
  ])('%i days left → %s', (days, expected) => {
    expect(sslThreshold(days)).toBe(expected);
  });
});

describe('planSslAlert', () => {
  const plan = (expiresInDays: number, alertedThreshold: number | null, previous?: number) =>
    planSslAlert({
      expiresAt: inDays(expiresInDays),
      previousExpiresAt: previous === undefined ? null : inDays(previous),
      alertedThreshold,
      now: NOW,
    });

  it('does nothing with more than 14 days left', () => {
    expect(plan(30, null)).toEqual({ alertedThreshold: null, alert: null });
  });

  it('alerts when a new threshold is reached', () => {
    expect(plan(14, null)).toEqual({
      alertedThreshold: 14,
      alert: { threshold: 14, daysLeft: 14 },
    });
    expect(plan(7, 14, 7)).toEqual({ alertedThreshold: 7, alert: { threshold: 7, daysLeft: 7 } });
    expect(plan(1, 7, 1)).toEqual({ alertedThreshold: 1, alert: { threshold: 1, daysLeft: 1 } });
  });

  it('never repeats a threshold', () => {
    expect(plan(13, 14, 13)).toEqual({ alertedThreshold: 14, alert: null });
    expect(plan(0, 1, 0)).toEqual({ alertedThreshold: 1, alert: null });
    expect(plan(-3, 1, -3)).toEqual({ alertedThreshold: 1, alert: null });
  });

  it('jumps straight to the lowest threshold reached', () => {
    expect(plan(3, null)).toEqual({ alertedThreshold: 7, alert: { threshold: 7, daysLeft: 3 } });
    expect(plan(-2, null)).toEqual({ alertedThreshold: 1, alert: { threshold: 1, daysLeft: -2 } });
  });

  it('forgets earlier alerts after a renewal', () => {
    expect(plan(90, 1, 1)).toEqual({ alertedThreshold: null, alert: null });
    // A short-lived renewed certificate that is already inside 14 days alerts again.
    expect(plan(10, 7, 5)).toEqual({
      alertedThreshold: 14,
      alert: { threshold: 14, daysLeft: 10 },
    });
  });
});
