/**
 * Railway infrastructure for the API, worker, Postgres and Redis (the web app runs on Vercel).
 * Applied with the Railway CLI (5.42.1+, Node 22+), from the repo root:
 *   cd .railway && npm install && cd ..
 *   railway link            # once, pick the project
 *   railway config plan     # preview the diff against the live environment
 *   railway config apply
 * Railway does not read this file during deploys; deploys come from GitHub pushes to main.
 *
 * Secrets are project shared variables, set once in the dashboard (Project Settings → Shared
 * Variables) or with the CLI, never in this file. See README "Deployment".
 */
import {
  type BuildConfig,
  defineRailway,
  github,
  postgres,
  project,
  redis,
  service,
} from 'railway/iac';

const REPO = 'mubarak23/palsewatch';

export default defineRailway((ctx) => {
  const db = postgres('postgres');
  const cache = redis('redis');

  // checkSuites: deploy a commit on main only after its GitHub checks (CI) pass.
  const source = github(REPO, { branch: 'main', checkSuites: true });

  // One Dockerfile for both services. Rebuild only when the API or its packages change.
  const build = {
    builder: 'DOCKERFILE',
    dockerfilePath: 'apps/api/Dockerfile',
    watchPatterns: [
      '/apps/api/**',
      '/packages/shared/**',
      '/packages/tsconfig/**',
      '/package.json',
      '/pnpm-lock.yaml',
      '/pnpm-workspace.yaml',
    ],
  } satisfies BuildConfig;

  const env = {
    NODE_ENV: 'production',
    DATABASE_URL: db.env.DATABASE_URL,
    REDIS_URL: cache.env.REDIS_URL,
    COOKIE_SECURE: 'true',
    ALLOW_PRIVATE_TARGETS: 'false',
    LOG_LEVEL: 'info',
    // Shared variables (set by you): the same values for both services.
    JWT_SECRET: ctx.shared.JWT_SECRET,
    WEBHOOK_SIGNING_SECRET: ctx.shared.WEBHOOK_SIGNING_SECRET,
    RESEND_API_KEY: ctx.shared.RESEND_API_KEY,
    ALERT_FROM_EMAIL: ctx.shared.ALERT_FROM_EMAIL,
    // The Vercel URL users open, used for links in alert emails. WEB_ORIGIN is validated but
    // not used yet (the browser reaches the API through Vercel's rewrite, so no CORS).
    NEXT_PUBLIC_APP_URL: ctx.shared.APP_URL,
    WEB_ORIGIN: ctx.shared.APP_URL,
  };

  const api = service('api', {
    source,
    build,
    // The image's default command is `node dist/main.js`; PORT comes from Railway.
    preDeploy: 'npm run migration:deploy',
    healthcheck: '/api/health',
    healthcheckTimeout: 60,
    deploy: { restartPolicyType: 'ON_FAILURE', restartPolicyMaxRetries: 10 },
    env: {
      ...env,
      // Vercel's rewrite proxy + Railway's edge proxy (see DECISIONS, Phase 6 Part 3).
      TRUST_PROXY_HOPS: '2',
    },
  });

  const worker = service('worker', {
    source,
    build,
    start: 'node dist/worker.js',
    deploy: { restartPolicyType: 'ALWAYS' },
    env,
  });

  return project('pulsewatch', { resources: [db, cache, api, worker] });
});
