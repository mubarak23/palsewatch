import { formatDuration, formatMs, formatRelative, formatUptime } from './format';

describe('format helpers', () => {
  it('formatMs', () => {
    expect(formatMs(142)).toBe('142 ms');
    expect(formatMs(1840)).toBe('1.84 s');
    expect(formatMs(null)).toBe('—');
  });

  it('formatUptime', () => {
    expect(formatUptime(99.983)).toBe('99.98%');
    expect(formatUptime(100)).toBe('100.00%');
    expect(formatUptime(null)).toBe('—');
  });

  it('formatDuration', () => {
    expect(formatDuration(8040)).toBe('2h 14m');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(120)).toBe('2m');
    expect(formatDuration(90061)).toBe('1d 1h');
    expect(formatDuration(null)).toBe('—');
  });

  it('formatRelative', () => {
    expect(formatRelative(new Date(Date.now() - 3 * 60_000))).toBe('3 minutes ago');
    expect(formatRelative(null)).toBe('—');
  });
});
