import { bullConnection } from './redis-connection';

describe('bullConnection', () => {
  it('parses host, port, credentials and db', () => {
    expect(bullConnection('redis://user:p%40ss@cache.internal:6380/3', 'worker')).toMatchObject({
      host: 'cache.internal',
      port: 6380,
      username: 'user',
      password: 'p@ss',
      db: 3,
      tls: undefined,
      family: 0,
      maxRetriesPerRequest: null,
    });
  });

  it('defaults the port and db, enables TLS for rediss://', () => {
    expect(bullConnection('rediss://redis.example.com', 'producer')).toMatchObject({
      port: 6379,
      db: 0,
      tls: {},
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
  });
});
