import { BlockedTargetError, checkTarget, type ResolveHost, TargetResolutionError } from './guard';

/** Fake DNS: no network in unit tests. */
const DNS: Record<string, string[]> = {
  'api.example.com': ['93.184.216.34'],
  'v6.example.com': ['2606:2800:220:1:248:1893:25c8:1946'],
  'internal-db.example.com': ['10.0.0.5'],
  // DNS rebinding style: one public and one private answer.
  'mixed.example.com': ['93.184.216.34', '127.0.0.1'],
  'metadata.example.com': ['169.254.169.254'],
  'mapped.example.com': ['::ffff:127.0.0.1'],
};

const resolve: ResolveHost = async (host) => {
  const addresses = DNS[host];
  if (!addresses)
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
  return addresses;
};

const check = (url: string, allowPrivate = false) => checkTarget(url, { allowPrivate, resolve });

describe('checkTarget', () => {
  it.each([
    'https://api.example.com/health',
    'http://api.example.com:8080/health',
    'https://api.example.com:8443/',
    'http://api.example.com:80/',
    'https://api.example.com:443/',
    'https://v6.example.com/',
    'http://93.184.216.34/',
    'http://[2606:2800:220:1:248:1893:25c8:1946]/',
  ])('allows %s', async (url) => {
    await expect(check(url)).resolves.toMatchObject({ url: expect.any(URL) });
  });

  it('returns the resolved addresses', async () => {
    await expect(check('https://api.example.com/')).resolves.toMatchObject({
      addresses: ['93.184.216.34'],
    });
  });

  it.each([
    ['loopback', 'http://127.0.0.1/'],
    ['loopback (other)', 'http://127.1.2.3/'],
    ['private 10/8', 'http://10.0.0.1/'],
    ['private 172.16/12', 'http://172.16.0.1/'],
    ['private 192.168/16', 'http://192.168.1.1/'],
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data/'],
    ['alibaba metadata', 'http://100.100.100.200/'],
    ['carrier-grade NAT', 'http://100.64.0.1/'],
    ['unspecified', 'http://0.0.0.0/'],
    ['broadcast', 'http://255.255.255.255/'],
    ['multicast', 'http://224.0.0.1/'],
    ['IPv6 loopback', 'http://[::1]/'],
    ['IPv4-mapped IPv6 loopback', 'http://[::ffff:127.0.0.1]/'],
    ['IPv6 unique local', 'http://[fd00::1]/'],
    ['AWS IPv6 metadata', 'http://[fd00:ec2::254]/'],
    ['IPv6 link local', 'http://[fe80::1]/'],
    ['decimal IP', 'http://2130706433/'],
    ['octal IP', 'http://0177.0.0.1/'],
    ['hex IP', 'http://0x7f000001/'],
    ['short IP', 'http://127.1/'],
    ['localhost', 'http://localhost/'],
    ['localhost subdomain', 'http://api.localhost/'],
    ['localhost with trailing dot', 'http://localhost./'],
    ['.internal', 'http://db.internal/'],
    ['GCP metadata host', 'http://metadata.google.internal/'],
    ['hostname resolving to private', 'https://internal-db.example.com/'],
    ['any private answer among several', 'https://mixed.example.com/'],
    ['hostname resolving to metadata', 'https://metadata.example.com/'],
    ['hostname resolving to mapped loopback', 'https://mapped.example.com/'],
  ])('blocks %s (%s)', async (_label, url) => {
    await expect(check(url)).rejects.toBeInstanceOf(BlockedTargetError);
  });

  it.each([
    ['ftp', 'ftp://files.example.com/'],
    ['file', 'file:///etc/passwd'],
    ['javascript', 'javascript:alert(1)'],
    ['userinfo', 'http://user:pass@api.example.com/'],
    ['username only', 'http://user@api.example.com/'],
    ['port 22', 'http://api.example.com:22/'],
    ['port 6379', 'http://api.example.com:6379/'],
    ['port 3000', 'https://api.example.com:3000/'],
    ['not a URL', 'not a url'],
  ])('rejects %s (%s)', async (_label, url) => {
    await expect(check(url)).rejects.toBeInstanceOf(BlockedTargetError);
  });

  it('reports a DNS failure separately from a blocked target', async () => {
    await expect(check('https://nope.example.com/')).rejects.toBeInstanceOf(TargetResolutionError);
  });

  describe('with allowPrivate (dev/E2E)', () => {
    it('allows private and loopback addresses', async () => {
      await expect(check('http://127.0.0.1:8080/', true)).resolves.toBeDefined();
      await expect(check('https://internal-db.example.com/', true)).resolves.toBeDefined();
    });

    it('still blocks cloud metadata endpoints', async () => {
      await expect(check('http://169.254.169.254/', true)).rejects.toBeInstanceOf(
        BlockedTargetError,
      );
      await expect(check('http://[fd00:ec2::254]/', true)).rejects.toBeInstanceOf(
        BlockedTargetError,
      );
    });

    it('still enforces protocol, userinfo, port and hostname rules', async () => {
      await expect(check('ftp://127.0.0.1/', true)).rejects.toBeInstanceOf(BlockedTargetError);
      await expect(check('http://a:b@127.0.0.1/', true)).rejects.toBeInstanceOf(BlockedTargetError);
      await expect(check('http://127.0.0.1:22/', true)).rejects.toBeInstanceOf(BlockedTargetError);
      await expect(check('http://metadata.google.internal/', true)).rejects.toBeInstanceOf(
        BlockedTargetError,
      );
    });
  });
});
