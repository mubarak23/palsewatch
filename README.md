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

  subgraph render [Render: one web service]
    api["API<br/>NestJS, REST + SSE"]
    worker["Worker<br/>NestJS, BullMQ consumers"]
  end
  redis[(Render Key Value<br/>queues, pub/sub, cache)]
  pg[(Supabase Postgres)]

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
- The API and the worker are separate programs (`main.js`, `worker.js`). On Render's free plan they run in one process (`combined.js`), because free plans have no background workers. With paid hosting, run them as two services.

```
apps/web          Next.js 15 (App Router), Tailwind v4, shadcn/ui, TanStack Query
apps/api          NestJS 10: HTTP API (src/main.ts) and worker (src/worker.ts), one Dockerfile
packages/shared   enums, zod schemas, response types, SSE event names
packages/tsconfig shared tsconfig bases
render.yaml       Render Blueprint (backend + Redis)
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
docker run --env-file prod.env pulsewatch-api node dist/combined.js     # API + worker in one process
```

- **Image:** `node:20-slim` with production dependencies only.
- **User:** runs as the unprivileged `node` user, and the app files are owned by root, so the app can't modify them.
- **Health check:** the API image checks `GET /api/health`, which verifies the database and Redis.
- **Port:** the API listens on `API_PORT`, or `PORT` when `API_PORT` isn't set.

## Deployment

The web app goes on **Vercel**, the backend on **Render's free plan** ([render.yaml](render.yaml)), and the database on **Supabase's free plan**. Each platform needs the other's URL, so follow this order.

### How the free plan shapes the backend

| Render free-plan limit                              | What PulseWatch does                                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| No background workers                               | One web service runs the API and the worker together (`node dist/combined.js`)                                                     |
| No pre-deploy command                               | Migrations run in the start command, before the app starts (safe: one instance)                                                    |
| Sleeps after 15 minutes without incoming traffic    | Add a monitor for PulseWatch's own `/api/health` (step 4), plus an external pinger as a backup                                     |
| 0.1 CPU, 512 MB RAM                                 | Worker concurrency 5; the combined process used about 200 MB in testing                                                            |
| 750 free hours a month per workspace                | Enough for one service running all month, so keep other free services in another workspace                                         |
| Free Key Value: 25 MB, **emptied on every restart** | No eviction (BullMQ needs it), short event streams, and the worker re-registers its schedules within a minute of finding them gone |
| Free Postgres is **deleted after 30 days**          | Supabase instead (500 MB free, no expiry)                                                                                          |

### 1. Supabase (database)

1. Create a project on [supabase.com](https://supabase.com). Pick the region closest to Render's Oregon region (e.g. West US).
2. Open **Connect** and copy the **Session pooler** connection string. It looks like `postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`.
   - Use the session pooler, not the direct connection. The direct address is IPv6-only on the free plan, and Render connects out over IPv4.
   - Percent-encode special characters in the password.
3. Add `?uselibpqcompat=true&sslmode=require` to the end. This encrypts the connection, as Supabase's `sslmode=require` does. Without `uselibpqcompat`, the Postgres driver treats `require` as "verify the certificate" and the connection fails.
   - To verify the certificate as well, download the CA certificate (Database Settings → SSL Configuration), put its PEM text in `DATABASE_SSL_CA`, and leave `sslmode` out of the URL.

### 2. Render (API + worker, Redis)

1. On [render.com](https://render.com), choose **New → Blueprint**, connect GitHub and select this repository. Render reads `render.yaml` and creates the `pulsewatch-api` web service and the `pulsewatch-redis` Key Value instance, both free.
2. Render asks for the variables marked `sync: false`:

   | Variable                            | Value                                                                  |
   | ----------------------------------- | ---------------------------------------------------------------------- |
   | `DATABASE_URL`                      | the Supabase URL from step 1                                           |
   | `DATABASE_SSL_CA`                   | leave empty (or the CA certificate, see step 1)                        |
   | `NEXT_PUBLIC_APP_URL`, `WEB_ORIGIN` | leave empty for now; set them in step 3                                |
   | `RESEND_API_KEY`                    | your Resend key, or empty to log emails instead of sending them        |
   | `ALERT_FROM_EMAIL`                  | e.g. `PulseWatch <alerts@your-domain.com>` on a domain Resend verified |

   `JWT_SECRET` and `WEBHOOK_SIGNING_SECRET` are generated by Render. Webhook receivers need the signing secret, so copy it from the service's **Environment** page.

3. Render builds the Docker image, runs the migrations, starts the app, and waits for `/api/health`. Later deploys happen on every push to `main` **after CI passes**, and only when the API or its packages changed.
4. Check it: `curl https://pulsewatch-api.onrender.com/api/health` (your service URL is on its dashboard page) should return `{"status":"ok","db":"up","redis":"up"}`.

### 3. Vercel (web)

1. Import the repository and set **Root Directory** to `apps/web`. [apps/web/vercel.json](apps/web/vercel.json) sets the monorepo install and build commands.
2. Set the environment variables:

   | Variable                  | Value                                                      |
   | ------------------------- | ---------------------------------------------------------- |
   | `API_INTERNAL_URL`        | the Render URL, e.g. `https://pulsewatch-api.onrender.com` |
   | `NEXT_PUBLIC_APP_URL`     | the Vercel URL (or your own domain)                        |
   | `NEXT_PUBLIC_API_MOCKING` | `disabled`                                                 |

3. Deploy. Then on Render set `NEXT_PUBLIC_APP_URL` and `WEB_ORIGIN` to the Vercel URL; Render redeploys.

Vercel deploys every push (including preview builds) and doesn't wait for CI; Render does.

### 4. Keep the backend awake

A sleeping free service runs no checks. Two things keep it awake:

1. **In PulseWatch,** register an account and add a monitor for `https://<your-render-url>/api/health`, every 1 minute. Each check is an incoming request to the service. As a bonus, you get alerts and a status-page entry for the backend itself.
2. **As a backup,** a free external pinger (for example cron-job.org or UptimeRobot) hitting the same URL every 5–10 minutes. It wakes the service if it ever sleeps, for example after a restart.

### Environment variables

The full list, with defaults, is in [.env.example](.env.example) and validated at startup by [apps/api/src/config/env.ts](apps/api/src/config/env.ts). Invalid config stops the process with a list of problems; empty values count as unset. The ones that matter in production:

| Variable                             | Production value                                                         |
| ------------------------------------ | ------------------------------------------------------------------------ |
| `NODE_ENV`                           | `production` (turns on the checks below and HSTS)                        |
| `DATABASE_URL`                       | Supabase session pooler URL                                              |
| `DATABASE_POOL_MAX`                  | `4` on Render free (two pools in one process)                            |
| `DATABASE_SSL_CA`                    | optional CA certificate for verified TLS                                 |
| `REDIS_URL`                          | from Render's Key Value                                                  |
| `JWT_SECRET`                         | 32+ random characters; the placeholder is refused                        |
| `WEBHOOK_SIGNING_SECRET`             | random; `change-me` is refused                                           |
| `COOKIE_SECURE`                      | `true` (required)                                                        |
| `ALLOW_PRIVATE_TARGETS`              | `false` (required)                                                       |
| `E2E_MIN_INTERVAL`                   | unset (required)                                                         |
| `TRUST_PROXY_HOPS`                   | `2` behind Vercel + Render, so rate limits see the real client IP        |
| `WORKER_CONCURRENCY`                 | `5` on Render free                                                       |
| `NEXT_PUBLIC_APP_URL`, `WEB_ORIGIN`  | the web app's URL (links in alert emails; `WEB_ORIGIN` is reserved)      |
| `RESEND_API_KEY`, `ALERT_FROM_EMAIL` | Resend key and a sender on a verified domain                             |
| `API_INTERNAL_URL` (web)             | the API's URL, used by the rewrite and by the status page's server fetch |
| `API_PORT` / `PORT`                  | Render sets `PORT`; leave `API_PORT` unset                               |

### Production checklist

- [ ] `NODE_ENV=production`, `COOKIE_SECURE=true`, strong `JWT_SECRET` and `WEBHOOK_SIGNING_SECRET` (the API refuses to start otherwise).
- [ ] `ALLOW_PRIVATE_TARGETS=false` and no `E2E_MIN_INTERVAL` (also enforced).
- [ ] `TRUST_PROXY_HOPS` matches the proxies in front of the API (`2` for Vercel + Render; check it after the first deploy, see Security notes).
- [ ] Health checks on `GET /api/health` (database and Redis).
- [ ] Keep-awake monitor and external pinger set up (free plan).
- [ ] Resend domain verified, and a test alert sent from the Alerts page.
- [ ] After the first deploy, open a monitor page and confirm the **Live** badge stays green for a few minutes (SSE through Vercel, see Known limitations).
- [ ] When moving to paid hosting: run the worker as its own service (`node dist/worker.js`), run migrations as a pre-deploy step, and use a Redis with persistence.

## Security notes

- **The worker is the component that makes outbound requests**, to URLs that users choose. The SSRF guard blocks private, loopback, link-local and metadata addresses (including IPv6 forms that embed them) and pins each connection to the checked IP. A real product should add network-level defence as well:
  - run the worker in its **own network or region**, away from the database and internal services;
  - apply **egress rules** that deny private ranges and the metadata endpoint at the firewall, so an application bug can't reach them.

  On Render's free plan the worker shares a process with the API and there is no egress filtering, so the guard is the only layer.

- **Client IPs:** with `TRUST_PROXY_HOPS=2`, the API trusts the last two `X-Forwarded-For` entries. The Render URL is public, so someone calling the API directly (not through Vercel) can choose the IP that the logged-out rate limits see (login and register). Logged-in limits are per user and unaffected. How many entries Render's own proxy adds hasn't been measured; if login rate limits seem shared between users, adjust `TRUST_PROXY_HOPS`.
- **Headers:** the API sends a `default-src 'none'` CSP and HSTS in production. The web app sends a CSP, `X-Frame-Options: DENY`, a strict referrer policy, and HSTS when served over https.
- **Secrets** live only in Render and Vercel variables, never in the repo. `.env` is gitignored.

## Known limitations

- **SSE through Vercel's rewrite has not been tested on Vercel itself.** If Vercel buffers or cuts long responses, the client reconnects and refetches, so the page stays correct but updates arrive late. The fallback is to connect `EventSource` straight to the API on a shared parent domain (see DECISIONS).
- No end-to-end browser tests yet (Playwright). Unit and integration tests cover the API and components.
- Check history is kept for 30 days, so the 90-day uptime bar fills up over time.
- **Free-plan hosting:** a cold start takes about a minute if the backend ever sleeps; Supabase's 500 MB holds roughly 30 monitors checked every minute for 30 days; Supabase pauses projects after a week of inactivity (constant checks should prevent it, but Supabase doesn't define "activity").
