import { isProtectedPath, loginRedirectPath } from './route-protection';

describe('route protection', () => {
  it.each([
    ['/dashboard', true],
    ['/monitors', true],
    ['/monitors/123/edit', true],
    ['/incidents/abc', true],
    ['/alerts', true],
    ['/settings', true],
    ['/dev/ui', true],
    ['/login', false],
    ['/register', false],
    ['/status/acme-1a2b', false],
    ['/', false],
    ['/dashboards-public', false],
    ['/monitorsx', false],
  ])('%s protected: %s', (path, expected) => {
    expect(isProtectedPath(path)).toBe(expected);
  });

  it('keeps the original path and query in ?next=', () => {
    expect(loginRedirectPath('/monitors', '?status=DOWN&page=2')).toBe(
      '/login?next=%2Fmonitors%3Fstatus%3DDOWN%26page%3D2',
    );
  });
});
