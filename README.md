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
| `pnpm test:e2e`                                                       | build the E2E stack, then run the Playwright suite     |
| `pnpm format:check`                                                   | Prettier check (CI runs it)                            |
| `pnpm --filter api seed`                                              | (re)create the demo account and data (not production)  |
| `pnpm --filter api start:api` / `start:worker`                        | run the built API / worker                             |
| `pnpm --filter api migration:run`                                     | build, then apply migrations                           |
| `pnpm --filter api migration:deploy`                                  | apply already-compiled migrations (used in production) |
| `pnpm --filter api migration:generate src/database/migrations/<Name>` | generate a migration from entity changes               |

### Tests

- **Unit tests:** Jest for the API, Vitest and Testing Library for the web app.
- **Integration tests** (`pnpm test:int`): run the real Nest app against Postgres and Redis. They create and migrate their own `<db>_test` database, use their own BullMQ prefix, and never send real email.
- **End-to-end tests** (`pnpm test:e2e`, in [`e2e/`](e2e/)): Playwright drives the real web app, API and worker against a fake target server whose `/health` switches between 200 and 503. See [E2E tests](#e2e-tests).
- **CI** (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`:
  - format, lint, typecheck and unit tests;
  - integration tests against Postgres 16 and Redis 7 service containers;
  - the Playwright E2E suite, with its report uploaded as an artifact;
  - a build of every app;
  - a build of both Docker targets.

### E2E tests

`pnpm test:e2e` builds the API into `apps/api/dist-e2e` and the web app into `apps/web/.next-e2e`, then Playwright starts three servers and runs the specs. None of it touches a running dev stack:

| Server        | Port | Notes                                                                   |
| ------------- | ---- | ----------------------------------------------------------------------- |
| Target server | 8080 | `GET /health`; `POST /__toggle?status=503` switches it                  |
| API + worker  | 4100 | one process (`combined.js`); its own database and BullMQ prefix (`e2e`) |
| Web           | 3100 | `next start` of the E2E build, proxying `/api` to port 4100             |

The API runs with `ALLOW_PRIVATE_TARGETS=true`, failure and recovery thresholds of 2, `E2E_MIN_INTERVAL=5` and no Resend key (alert emails are logged and recorded as sent). It never reads the repo's `.env`; every setting is in [`e2e/stack.ts`](e2e/stack.ts).

```bash
pnpm --filter e2e exec playwright install chromium   # once
# The database is dropped and recreated on every run; its name must contain "e2e".
export E2E_DATABASE_URL=postgres://pulsewatch:pulsewatch@localhost:5432/pulsewatch_e2e  # the default
pnpm test:e2e
pnpm --filter e2e e2e        # re-run without rebuilding
pnpm --filter e2e e2e:ui     # Playwright UI mode
```

Specs:

- `monitoring.spec.ts`: register; add an email alert channel; create a monitor for the target (then switch it to the 5 s E2E interval, which the form doesn't offer); see it **UP** on the dashboard and the monitors list; switch the target to 503 and see **DOWN** and an open incident within 30 s; see a "Monitor down" delivery marked Sent; switch back and see the incident resolve with "Incident resolved" on its timeline.
- `mobile.spec.ts`: on an iPhone 13 viewport, the menu opens and reaches the monitors page.
- `layout.spec.ts`: every page and the main overlays at 375 px with long names and URLs: no sideways page scroll, nothing outside the viewport or its scroll box, tables fit without scrolling, and tap targets pass axe `target-size`. `LAYOUT_SHOTS_DIR=/some/dir` saves a screenshot of each page.
- `a11y.spec.ts`: [axe](https://github.com/dequelabs/axe-core) (WCAG 2.0/2.1 A and AA rules) on login, register, dashboard, monitors (list, new, details, edit), incidents (list and details, with a real incident), alerts, settings and the public status page, in light and dark themes. Any serious or critical violation fails; the full axe output is attached to the report.

The SSRF guard only allows ports 80, 443, 8080 and 8443, so the target uses 8080 (`E2E_TARGET_PORT=8443` if 8080 is taken).

## Docker

Render runs the backend on its Node runtime (see Deployment), so Docker is optional. The image is for other hosts and for local production tests, and CI builds it on every run. One image definition covers the API and the worker, built from the repo root because the API depends on `packages/shared`:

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

The web app goes on **Vercel**, the backend on **Render's free plan** with the Node runtime ([render.yaml](render.yaml)), and the database on **Supabase's free plan**. Each platform needs the other's URL, so follow this order.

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

### 2. Render (API + worker, and Redis)

Render builds the monorepo with pnpm, then runs the API and the worker together from `apps/api`. Use the Blueprint, or create the services by hand with the same settings.

**With the Blueprint (recommended):**

1. On [render.com](https://render.com), choose **New → Blueprint**, connect GitHub and select this repository. Render reads `render.yaml` and creates the `pulsewatch-api` web service and the `pulsewatch-redis` Key Value instance, both free, with every setting and variable below.
2. Render asks for the variables marked `sync: false`:

   | Variable                            | Value                                                                  |
   | ----------------------------------- | ---------------------------------------------------------------------- |
   | `DATABASE_URL`                      | the Supabase URL from step 1                                           |
   | `DATABASE_SSL_CA`                   | leave empty (or the CA certificate, see step 1)                        |
   | `NEXT_PUBLIC_APP_URL`, `WEB_ORIGIN` | leave empty for now; set them in step 3                                |
   | `RESEND_API_KEY`                    | your Resend key, or empty to log emails instead of sending them        |
   | `ALERT_FROM_EMAIL`                  | e.g. `PulseWatch <alerts@your-domain.com>` on a domain Resend verified |

   `JWT_SECRET` and `WEBHOOK_SIGNING_SECRET` are generated by Render. Webhook receivers need the signing secret, so copy it from the service's **Environment** page.

**By hand:**

1. Create the Key Value first (see "Redis" below).
2. Choose **New → Web Service**, select this repository, and use:

   | Setting           | Value                                                                   |
   | ----------------- | ----------------------------------------------------------------------- |
   | Language          | **Node**                                                                |
   | Branch            | `main`                                                                  |
   | Root Directory    | empty (the build needs the whole monorepo)                              |
   | Build Command     | `pnpm install --frozen-lockfile && pnpm turbo run build --filter=api`   |
   | Start Command     | `cd apps/api && npm run migration:deploy && exec node dist/combined.js` |
   | Instance Type     | **Free**                                                                |
   | Region            | the Key Value's region                                                  |
   | Health Check Path | `/api/health` (under Advanced)                                          |
   | Auto-Deploy       | **After CI Checks Pass**                                                |

3. Under **Environment**, add:

   | Variable                               | Value                                                      |
   | -------------------------------------- | ---------------------------------------------------------- |
   | `NODE_VERSION`                         | `20`                                                       |
   | `NODE_ENV`                             | `production`                                               |
   | `DATABASE_URL`                         | the Supabase URL from step 1                               |
   | `DATABASE_POOL_MAX`                    | `4`                                                        |
   | `REDIS_URL`                            | the Key Value's **Internal Key Value URL**                 |
   | `JWT_SECRET`, `WEBHOOK_SIGNING_SECRET` | each from `openssl rand -hex 32` (run it in your terminal) |
   | `COOKIE_SECURE`                        | `true`                                                     |
   | `ALLOW_PRIVATE_TARGETS`                | `false`                                                    |
   | `TRUST_PROXY_HOPS`                     | `2`                                                        |
   | `WORKER_CONCURRENCY`                   | `5`                                                        |
   | `RESEND_API_KEY`, `ALERT_FROM_EMAIL`   | as in the Blueprint table above                            |
   | `NEXT_PUBLIC_APP_URL`, `WEB_ORIGIN`    | set in step 3                                              |

**Why these commands:**

- **Build:** installs the workspace and builds only `packages/shared` and the API. Vercel builds the web app.
- **Start:** runs from the repo root, so it first moves into `apps/api`, where the `migration:deploy` script lives. Then it applies new migrations and starts the API and worker in one process. If a migration fails, the app doesn't start, the health check fails, and the previous deploy keeps serving. `exec` passes Render's stop signal straight to Node, for a clean shutdown.

**First deploy:** Render installs and builds (about a minute), runs the migrations, starts the app and waits for `/api/health`. The log should end with `Worker started (concurrency=5)` and `API listening on http://localhost:10000/api`. Later deploys happen on every push to `main` **after CI passes**, and only when the API or its packages changed.

**Check it:** `curl https://pulsewatch-api.onrender.com/api/health` (your service URL is on its dashboard page) should return `{"status":"ok","db":"up","redis":"up"}`.

#### Redis (Render's free Key Value)

PulseWatch needs Redis for its job queues, live-update events, rate limits and the status page cache. Render's **Key Value** is a Redis-compatible service with a free plan, and the Blueprint sets it up for you:

- **Created with the API.** `render.yaml` declares a free Key Value named `pulsewatch-redis`, in the same region as the API (Oregon). The Blueprint creates both.
- **Connected automatically.** The API's `REDIS_URL` comes from the Key Value's internal connection string (`fromService` in `render.yaml`), something like `redis://red-xxxxxxxx:6379`. You never copy or paste it, and Render updates it if it changes.
- **Private.** `ipAllowList: []` means no access from the internet. Only services in the same Render region can connect, over Render's private network, without a password.
- **Configured for BullMQ.** `maxmemoryPolicy: noeviction`: when memory is full, writes fail instead of Redis silently deleting queue keys, which would break the queues.

**Check that it works:** `/api/health` reports `"redis":"up"`. In the dashboard, `pulsewatch-redis` shows **Available**, and its **Metrics** tab shows memory use (one monitor uses roughly 30 KB).

**Free-plan limits to know:**

- 25 MB of memory and 50 connections. PulseWatch (API + worker together) uses around 15 connections.
- **No persistence:** a restart or maintenance empties it. Nothing permanent is stored in Redis (monitors, checks and incidents live in Postgres). Within a minute the worker notices its schedules are gone, re-creates them from the database, and checks resume. Alerts that were waiting to retry are re-queued by the same process.
- One free Key Value per Render workspace.

**Creating it by hand instead** (without the Blueprint, or to replace it):

1. In the Render dashboard, choose **New → Key Value**. Name it, pick the **same region** as the API, choose the **Free** plan, and set **Maxmemory Policy** to `noeviction`.
2. Once it's available, copy its **Internal Key Value URL** from the **Connect** menu.
3. On `pulsewatch-api`, open **Environment** and set `REDIS_URL` to that URL. Render redeploys.

**Connecting from your laptop** (optional, for debugging): add your IP under the Key Value's **Access Control**, then use the **External Key Value URL** (it starts with `rediss://`, which is TLS) with `redis-cli -u <url>`. Remove your IP afterwards.

**Why not another free Redis?** Hosted Redis services with a free tier (Upstash, for example) usually limit the number of commands per day or month. BullMQ's workers poll Redis constantly, even when idle, so they can use up such a quota within days. Render's Key Value has no command limit and stays on Render's private network.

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
- Check history is kept for 30 days, so the 90-day uptime bar fills up over time.
- **Free-plan hosting:** a cold start takes about a minute if the backend ever sleeps; Supabase's 500 MB holds roughly 30 monitors checked every minute for 30 days; Supabase pauses projects after a week of inactivity (constant checks should prevent it, but Supabase doesn't define "activity").

## Roadmap

Remaining work, in suggested order. Items come from the original build spec unless marked otherwise.

### MVP

- [x] **Settings: profile and password.** A profile form (name) and a change-password form (current and new password), using `PATCH /api/auth/me/profile` and `PATCH /api/auth/me/password`.
- [x] **Remove `PATCH /api/auth/me`.** Replaced by `PATCH /api/auth/me/profile` and `PATCH /api/auth/me/password`.
- [x] **Settings: danger zone** with a logout button (also still in the user menu).
- [x] **End-to-end tests (Playwright)** in `e2e/`, with a small target server whose `/health` can be switched between 200 and 503. The scenario:
  - [x] register a new user;
  - [x] create a monitor for the target server, and see it **UP** on the dashboard and the monitors list;
  - [x] switch the target to 503: within 30 s the monitor is **DOWN** and an incident is open;
  - [x] an alert delivery is recorded;
  - [x] switch back to 200: the incident resolves and the timeline shows "Incident resolved";
  - [x] on a phone viewport (iPhone 13), the menu opens and reaches the monitors page.
- [x] **Accessibility audit:** axe checks in Playwright on the main pages, with 0 serious violations (`e2e/tests/a11y.spec.ts`, light and dark).
- [x] **Mobile polish pass** at 375 px across every page (`e2e/tests/layout.spec.ts`).
- [x] **Playwright in CI:** an E2E job that builds and starts the stack, with the Playwright report uploaded as an artifact.

### Production checks

- [ ] Confirm live updates (SSE) work through Vercel: the **Live** badge on a monitor page stays green.
- [ ] Confirm `TRUST_PROXY_HOPS=2` is right behind Vercel and Render (logged-out rate limits apply per visitor, not to everyone at once).
- [ ] Configure email alerts on Render (`RESEND_API_KEY`, `ALERT_FROM_EMAIL` on a verified domain) and send a test from the Alerts page.
- [ ] Set up the keep-awake monitor and an external pinger for the free Render service (see [Deployment](#4-keep-the-backend-awake)).

### When moving to paid hosting

- [ ] Run the worker as its own service (`node dist/worker.js`) instead of sharing a process with the API.
- [ ] Run migrations as a pre-deploy step instead of in the start command.
- [ ] Use a Redis with persistence.

### Housekeeping (not in the spec)

- [ ] Add a favicon (`/favicon.ico` returns 404).
- [ ] Record in `docs/DECISIONS.md` why the worker uses a `setInterval` to restore lost BullMQ schedulers (the spec says recurring work goes through BullMQ, but this check exists for when Redis has lost the BullMQ schedules).

### After the MVP

- [ ] Multi-workspace membership and roles
- [ ] API keys for programmatic access
- [ ] Monitor tags and groups, with filtering
- [ ] Maintenance windows (suppress incidents)
- [ ] Incident acknowledgements
- [ ] PUT and other methods with a body (POST is done)
- [ ] CSV export of checks
- [ ] Hourly rollup tables and historical uptime reports (beyond the 30-day check retention)
- [ ] Multi-region workers
- [ ] Slack and Discord channels
