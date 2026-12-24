import { resolve } from 'node:path';
import { loadEnvConfig } from '@next/env';
import type { NextConfig } from 'next';
import { securityHeaders } from './src/lib/security-headers';

const monorepoRoot = resolve(process.cwd(), '../..');

// Env lives in the monorepo root .env; load it so rewrites and NEXT_PUBLIC_* see it.
loadEnvConfig(monorepoRoot);

const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
const headerOptions = {
  dev: process.env.NODE_ENV !== 'production',
  secure: (process.env.NEXT_PUBLIC_APP_URL ?? '').startsWith('https://'),
};

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingRoot: monorepoRoot,
  // A second build (E2E, production checks) can run next to `next dev` without sharing .next.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  async headers() {
    // Pages only: /api/* responses come from the API, which sets its own (stricter) headers.
    return [{ source: '/:path((?!api/).*)', headers: securityHeaders(headerOptions) }];
  },
  async rewrites() {
    // Browser calls /api/* on the Next.js origin, so auth cookies stay same-origin.
    return [{ source: '/api/:path*', destination: `${apiInternalUrl}/api/:path*` }];
  },
};

export default nextConfig;
