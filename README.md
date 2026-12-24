# PulseWatch

Uptime and latency monitoring for HTTP APIs. Add an endpoint and PulseWatch checks it on a schedule, records the response time, opens an incident when it goes down, alerts you by email or webhook, and publishes a public status page.

![Dashboard](docs/screenshots/dashboard-light.png)

Design decisions and trade-offs are recorded in [docs/DECISIONS.md](docs/DECISIONS.md).

## Features

- **HTTP monitors:** GET, HEAD and POST (with a request body), custom headers, an expected status code and an optional "body contains" check. Intervals from 30 seconds to 24 hours.
- **Checks run by a separate worker** on BullMQ, through an SSRF-guarded HTTP client: private, loopback and cloud-metadata addresses are blocked, DNS answers are pinned and every redirect is checked again.
- **Incidents:** opened after consecutive failures and resolved after consecutive successes, with a timeline. Minor or major severity depending on how long the outage lasts.
- **Alerts:** email (Resend) and signed webhooks, with retries and delivery history. Each channel picks its events: monitor down, monitor recovered, SSL expiring.
- **SSL expiry:** certificates are read every 6 hours and alerted at 14, 7 and 1 days left.
- **Metrics:** average, min, max and p95 latency, uptime over 1 h, 24 h, 7 d and 30 d, and a 90-day uptime bar.
- **Live updates** over server-sent events: status, checks and incidents update without reloading.
- **Public status page** per workspace (opt-in), cached in Redis and served by Next.js with ISR.
- Light and dark themes, and a mobile layout.

| Monitor details                                       | Status page                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| ![Monitor details](docs/screenshots/monitor-dark.png) | ![Public status page](docs/screenshots/status-page-light.png) |
| ![Incidents](docs/screenshots/incidents-light.png)    | ![Alert channels](docs/screenshots/alerts-light.png)          |

<p>
  <img src="docs/screenshots/mobile-dashboard-light.png" alt="Dashboard on a phone" width="260" />
  <img src="docs/screenshots/mobile-status-page-dark.png" alt="Status page on a phone, dark theme" width="260" />
</p>

## Architecture

```mermaid
flowchart LR
  browser([Browser])
  visitor([Status page visitor])

  subgraph vercel [Vercel]
    web["Next.js 15 web app<br/>/api/* rewrite to the API"]
  end

  subgraph railway [Railway]
    api["API<br/>NestJS, REST + SSE"]
    worker["Worker<br/>NestJS, BullMQ consumers"]
    pg[(Postgres)]
    redis[(Redis<br/>queues, pub/sub, cache)]
  end

  targets[[Monitored endpoints]]
  resend[[Resend email]]
  hooks[[Webhook receivers]]

  browser -->|pages, /api/*| web
  visitor -->|/status/slug| web
  web -->|rewrite, server fetch| api
  api --> pg
  api -->|enqueue jobs, publish events| redis
  redis -->|events for SSE| api
  worker -->|consume jobs| redis
  worker --> pg
  worker -->|checks via SSRF guard| targets
  worker --> resend
  worker -->|signed POST| hooks
```

- The browser only talks to the web app. `/api/*` is rewritten to the API, so the session cookie stays on the web app's domain.
- The **API** serves REST and SSE and never calls monitored URLs. It enqueues work and reads results.
- The **worker** runs checks, opens and resolves incidents, sends alerts, scans SSL certificates and cleans up old data. It publishes events to Redis, and every API instance relays them to the browsers it has connected over SSE.
- Postgres holds everything durable. Redis holds the BullMQ queues, the event channel, rate-limit counters and the status page cache.

```
apps/web          Next.js 15 (App Router), Tailwind v4, shadcn/ui, TanStack Query
apps/api          NestJS 10: HTTP API (src/main.ts) and worker (src/worker.ts), one Dockerfile
packages/shared   enums, zod schemas, response types, SSE event names
packages/tsconfig shared tsconfig bases
.railway/         Railway infrastructure as code (API, worker, Postgres, Redis)
.github/          CI
```

## Local development

Requires Node 20+, pnpm 10, and Docker.

```bash
pnpm install
cp .env.example .env
docker compose up -d                 # postgres:5432, redis:6379 (add --profile mail for mailpit)
pnpm --filter api migration:run
pnpm --filter api seed               # demo@pulsewatch.dev / Password123
pnpm dev                             # web :3000, api :4000, worker
```

Open http://localhost:3000 and log in with the demo account (or register). To monitor `localhost` services during development, set `ALLOW_PRIVATE_TARGETS=true` (refused in production).

`NEXT_PUBLIC_API_MOCKING` controls the browser mocks (MSW):

| Value      | Behaviour                                                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `disabled` | Default. No mocks; everything uses the real API.                                                                                                                                |
| `enabled`  | Browser requests mocked; no API or database needed. `?mock=empty\|error\|loading` switches states. The public status page is rendered on the server, so it still needs the API. |

### Scripts

| Command                                                               | What it does                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------ |
| `pnpm dev`                                                            | shared (watch) + web + api + worker                    |
| `pnpm build`                                                          | builds every package                                   |
| `pnpm lint` / `pnpm typecheck` / `pnpm test`                          | run across the workspace via turbo                     |
| `pnpm test:int`                                                       | API integration tests (`<db>_test` database)           |
| `pnpm format:check`                                                   | Prettier check (CI runs it)                            |
| `pnpm --filter api seed`                                              | (re)create the demo account and data (not production)  |
| `pnpm --filter api start:api` / `start:worker`                        | run the built API / worker                             |
| `pnpm --filter api migration:run`                                     | build, then apply migrations                           |
| `pnpm --filter api migration:deploy`                                  | apply already-compiled migrations (used in production) |
| `pnpm --filter api migration:generate src/database/migrations/<Name>` | generate a migration from entity changes               |

### Tests

- **Unit tests:** Jest for the API, Vitest and Testing Library for the web app.
- **Integration tests** (`pnpm test:int`): run the real Nest app against Postgres and Redis. They create and migrate their own `<db>_test` database, use their own BullMQ prefix, and never send real email.
- **CI** (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`:
  - format, lint, typecheck and unit tests;
  - integration tests against Postgres 16 and Redis 7 service containers;
  - a build of every app;
  - a build of both Docker targets.

## Docker

One image definition for the API and the worker, built from the repo root because the API depends on `packages/shared`:

```bash
docker build -f apps/api/Dockerfile --target api    -t pulsewatch-api .
docker build -f apps/api/Dockerfile --target worker -t pulsewatch-worker .

docker run --env-file prod.env pulsewatch-api npm run migration:deploy   # migrations
docker run --env-file prod.env -p 4000:4000 pulsewatch-api               # API
docker run --env-file prod.env pulsewatch-worker                         # worker
```

- **Image:** `node:20-slim` with production dependencies only.
- **User:** runs as the unprivileged `node` user, and the app files are owned by root, so the app can't modify them.
- **Health check:** the API image checks `GET /api/health`, which verifies the database and Redis.
- **Port:** the API listens on `API_PORT`, or `PORT` when `API_PORT` isn't set.

## Deployment

The web app goes on **Vercel**. The API, worker, Postgres and Redis go on **Railway**, described as code in [.railway/railway.ts](.railway/railway.ts).

### 1. Railway (API, worker, Postgres, Redis)

1. Install the [Railway CLI](https://docs.railway.com/guides/cli), version 5.42.1 or newer, and Node 22+ (needed by the infrastructure-as-code SDK). Create an empty project, then run `railway link` in the repo root.
2. Give Railway's GitHub app access to the repository.
3. In **Project Settings → Shared Variables**, set:

   | Variable                 | Value                                                                      |
   | ------------------------ | -------------------------------------------------------------------------- |
   | `JWT_SECRET`             | `openssl rand -hex 32`                                                     |
   | `WEBHOOK_SIGNING_SECRET` | `openssl rand -hex 32` (receivers use it to verify webhook signatures)     |
   | `ALERT_FROM_EMAIL`       | e.g. `PulseWatch <alerts@your-domain.com>`, on a domain Resend verified    |
   | `RESEND_API_KEY`         | your Resend key (leave unset to log emails instead of sending them)        |
   | `APP_URL`                | the web app's URL, e.g. `https://pulsewatch.vercel.app` (set after step 2) |

4. Apply the infrastructure:

   ```bash
   (cd .railway && npm install)
   railway config plan      # preview
   railway config apply
   ```

   This creates:

   - **Postgres and Redis.**
   - **`api`:** built from the Dockerfile. Each deploy runs `npm run migration:deploy` first and waits for `/api/health` before switching traffic.
   - **`worker`:** the same image, started with `node dist/worker.js`.

   Both services deploy from `main` **only after CI passes**, and rebuild only when the API or its packages change.

5. On the `api` service, open **Settings → Networking → Generate Domain**. The web app needs this public URL.

### 2. Vercel (web)

1. Import the repository and set **Root Directory** to `apps/web`. [apps/web/vercel.json](apps/web/vercel.json) sets the monorepo install and build commands.
2. Set the environment variables:

   | Variable                  | Value                                |
   | ------------------------- | ------------------------------------ |
   | `API_INTERNAL_URL`        | `https://<api domain from step 1.5>` |
   | `NEXT_PUBLIC_APP_URL`     | the Vercel URL (or your own domain)  |
   | `NEXT_PUBLIC_API_MOCKING` | `disabled`                           |

3. Deploy. Then set `APP_URL` on Railway to the same URL and redeploy both services.

Vercel deploys every push (including preview builds) and doesn't wait for CI; Railway does.

### Environment variables

The full list, with defaults, is in [.env.example](.env.example) and validated at startup by [apps/api/src/config/env.ts](apps/api/src/config/env.ts). Invalid config stops the process with a list of problems. The ones that matter in production:

| Variable                             | Production value                                                         |
| ------------------------------------ | ------------------------------------------------------------------------ |
| `NODE_ENV`                           | `production` (turns on the checks below and HSTS)                        |
| `DATABASE_URL`, `REDIS_URL`          | from Railway's Postgres and Redis                                        |
| `JWT_SECRET`                         | 32+ random characters; the placeholder is refused                        |
| `WEBHOOK_SIGNING_SECRET`             | random; `change-me` is refused                                           |
| `COOKIE_SECURE`                      | `true` (required)                                                        |
| `ALLOW_PRIVATE_TARGETS`              | `false` (required)                                                       |
| `E2E_MIN_INTERVAL`                   | unset (required)                                                         |
| `TRUST_PROXY_HOPS`                   | `2` behind Vercel + Railway, so rate limits see the real client IP       |
| `NEXT_PUBLIC_APP_URL`, `WEB_ORIGIN`  | the web app's URL (links in alert emails; `WEB_ORIGIN` is reserved)      |
| `RESEND_API_KEY`, `ALERT_FROM_EMAIL` | Resend key and a sender on a verified domain                             |
| `API_INTERNAL_URL` (web)             | the API's URL, used by the rewrite and by the status page's server fetch |
| `API_PORT` / `PORT`                  | Railway sets `PORT`; leave `API_PORT` unset                              |

### Production checklist

- [ ] `NODE_ENV=production`, `COOKIE_SECURE=true`, strong `JWT_SECRET` and `WEBHOOK_SIGNING_SECRET` (the API refuses to start otherwise).
- [ ] `ALLOW_PRIVATE_TARGETS=false` and no `E2E_MIN_INTERVAL` (also enforced).
- [ ] `TRUST_PROXY_HOPS` matches the proxies in front of the API (`2` for Vercel + Railway).
- [ ] Health checks on `GET /api/health` (database and Redis).
- [ ] The worker runs as its own service, separate from the API.
- [ ] Migrations run before each deploy (`migration:deploy`), never at app start.
- [ ] Resend domain verified, and a test alert sent from the Alerts page.
- [ ] Postgres backups enabled on Railway.
- [ ] After the first deploy, open a monitor page and confirm the **Live** badge stays green for a few minutes (SSE through Vercel, see below).

## Security notes

- **The worker is the component that makes outbound requests**, to URLs that users choose. The SSRF guard blocks private, loopback, link-local and metadata addresses (including IPv6 forms that embed them) and pins each connection to the checked IP. A real product should add network-level defence as well:
  - run the worker in its **own network or region**, away from the database and internal services;
  - apply **egress rules** that deny private ranges and the metadata endpoint at the firewall, so an application bug can't reach them.

  Railway doesn't offer egress filtering, so on Railway the guard is the only layer.

- **Client IPs:** with `TRUST_PROXY_HOPS=2`, the API trusts the last two `X-Forwarded-For` entries. The Railway domain is public, so someone calling the API directly (not through Vercel) can choose the IP that the logged-out rate limits see (login and register). Logged-in limits are per user and unaffected. To close this, put the API on a custom domain behind a proxy that overwrites `X-Forwarded-For`, or restrict who can reach it.
- **Headers:** the API sends a `default-src 'none'` CSP and HSTS in production. The web app sends a CSP, `X-Frame-Options: DENY`, a strict referrer policy, and HSTS when served over https.
- **Secrets** live only in Railway and Vercel variables, never in the repo. `.env` is gitignored.

## Known limitations

- **SSE through Vercel's rewrite has not been tested on Vercel itself.** If Vercel buffers or cuts long responses, the client reconnects and refetches, so the page stays correct but updates arrive late. The fallback is to connect `EventSource` straight to the API on a shared parent domain (see DECISIONS).
- No end-to-end browser tests yet (Playwright). Unit and integration tests cover the API and components.
- Check history is kept for 30 days, so the 90-day uptime bar fills up over time.
