import { formatDay } from './date';

describe('formatDay', () => {
  const tz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = tz;
  });

  it.each(['UTC', 'America/New_York', 'Pacific/Auckland'])(
    'keeps the calendar day in %s',
    (zone) => {
      process.env.TZ = zone;
      expect(formatDay('2026-12-01')).toBe('Dec 1, 2026');
      expect(formatDay('2026-01-31')).toBe('Jan 31, 2026');
    },
  );
});
