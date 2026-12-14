import { getPageTitle, isNavItemActive } from './navigation';

describe('isNavItemActive', () => {
  it('matches the exact path and nested paths', () => {
    expect(isNavItemActive('/monitors', '/monitors')).toBe(true);
    expect(isNavItemActive('/monitors/abc/edit', '/monitors')).toBe(true);
  });

  it('does not match sibling paths that share a prefix', () => {
    expect(isNavItemActive('/monitorsx', '/monitors')).toBe(false);
    expect(isNavItemActive('/dashboard', '/monitors')).toBe(false);
  });
});

describe('getPageTitle', () => {
  it.each([
    ['/dashboard', 'Dashboard'],
    ['/monitors', 'Monitors'],
    ['/monitors/new', 'New monitor'],
    ['/monitors/abc', 'Monitor details'],
    ['/monitors/abc/edit', 'Edit monitor'],
    ['/incidents', 'Incidents'],
    ['/incidents/abc', 'Incident details'],
    ['/alerts', 'Alerts'],
    ['/settings', 'Settings'],
    ['/unknown', 'PulseWatch'],
  ])('%s → %s', (path, title) => {
    expect(getPageTitle(path)).toBe(title);
  });
});
