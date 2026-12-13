import { resolve } from 'node:path';
import { loadEnvConfig } from '@next/env';
import type { NextConfig } from 'next';

const monorepoRoot = resolve(process.cwd(), '../..');

// Env lives in the monorepo root .env; load it so rewrites and NEXT_PUBLIC_* see it.
loadEnvConfig(monorepoRoot);

const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingRoot: monorepoRoot,
  async rewrites() {
    // Browser calls /api/* on the Next.js origin, so auth cookies stay same-origin.
    return [{ source: '/api/:path*', destination: `${apiInternalUrl}/api/:path*` }];
  },
};

export default nextConfig;
