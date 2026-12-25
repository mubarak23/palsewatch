import { EnvValidationError, parseEnv } from './env';

const valid = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
  WEBHOOK_SIGNING_SECRET: 'secret',
};

describe('parseEnv', () => {
  it('applies defaults and coerces types', () => {
    const env = parseEnv({
      ...valid,
      API_PORT: '4100',
      COOKIE_SECURE: 'false',
      RESEND_API_KEY: '',
    });
    expect(env.API_PORT).toBe(4100);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.ALLOW_PRIVATE_TARGETS).toBe(false);
    expect(env.INCIDENT_FAILURE_THRESHOLD).toBe(2);
    expect(env.RESEND_API_KEY).toBeUndefined();
  });

  it('API_PORT falls back to PORT, and wins when both are set', () => {
    expect(parseEnv(valid).API_PORT).toBe(4000);
    expect(parseEnv({ ...valid, PORT: '8080' }).API_PORT).toBe(8080);
    expect(parseEnv({ ...valid, PORT: '8080', API_PORT: '4100' }).API_PORT).toBe(4100);
  });

  it('treats empty values as unset, so defaults apply', () => {
    const env = parseEnv({ ...valid, ALERT_FROM_EMAIL: '', API_PORT: '', PORT: '9000' });
    expect(env.ALERT_FROM_EMAIL).toBe('PulseWatch <alerts@pulsewatch.dev>');
    expect(env.API_PORT).toBe(9000);
    expect(() => parseEnv({ ...valid, JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
  });

  it('DATABASE_POOL_MAX defaults to 10; DATABASE_SSL_CA unescapes \\n', () => {
    expect(parseEnv(valid).DATABASE_POOL_MAX).toBe(10);
    expect(parseEnv(valid).DATABASE_SSL_CA).toBeUndefined();
    const ca = parseEnv({ ...valid, DATABASE_SSL_CA: '-----BEGIN-----\\nabc\\n-----END-----' });
    expect(ca.DATABASE_SSL_CA).toBe('-----BEGIN-----\nabc\n-----END-----');
  });

  it('TRUST_PROXY_HOPS defaults to 1 and accepts 0-5', () => {
    expect(parseEnv(valid).TRUST_PROXY_HOPS).toBe(1);
    expect(parseEnv({ ...valid, TRUST_PROXY_HOPS: '2' }).TRUST_PROXY_HOPS).toBe(2);
    expect(() => parseEnv({ ...valid, TRUST_PROXY_HOPS: '6' })).toThrow(/TRUST_PROXY_HOPS/);
    expect(() => parseEnv({ ...valid, TRUST_PROXY_HOPS: 'yes' })).toThrow(/TRUST_PROXY_HOPS/);
  });

  it('rejects missing required values', () => {
    expect(() => parseEnv({ NODE_ENV: 'development' })).toThrow(EnvValidationError);
  });

  it('rejects a short JWT secret', () => {
    expect(() => parseEnv({ ...valid, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  describe('production', () => {
    const prod = {
      ...valid,
      NODE_ENV: 'production',
      COOKIE_SECURE: 'true',
    };

    it('accepts a hardened config', () => {
      expect(parseEnv(prod).NODE_ENV).toBe('production');
    });

    it('refuses ALLOW_PRIVATE_TARGETS=true', () => {
      expect(() => parseEnv({ ...prod, ALLOW_PRIVATE_TARGETS: 'true' })).toThrow(
        /ALLOW_PRIVATE_TARGETS/,
      );
    });

    it('refuses E2E_MIN_INTERVAL', () => {
      expect(() => parseEnv({ ...prod, E2E_MIN_INTERVAL: '5' })).toThrow(/E2E_MIN_INTERVAL/);
    });

    it('requires secure cookies', () => {
      expect(() => parseEnv({ ...prod, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    });
  });
});
