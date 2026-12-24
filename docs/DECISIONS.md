# Decisions

Choices the spec (`plan.md`) leaves open, recorded as they are made.

## Base setup

| #   | Decision                                                                                                                                                                                                                                             | Why                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Repo root is this folder (`palsewatch/`); the workspace package is named `pulsewatch`. App packages are named `api` and `web` so `pnpm --filter api ...` works as written in the spec.                                                               | Matches spec commands.                                                                                                                              |
| 2   | `@pulsewatch/shared` compiles to **CommonJS** in `dist/` (with `.d.ts`). Both apps import the built output; turbo builds it first (`dependsOn: ["^build"]`). In dev, `tsc --watch` rebuilds it.                                                      | NestJS runs on CommonJS; Next.js consumes CJS fine. One build serves both.                                                                          |
| 3   | **Zod 3** (`^3.24`).                                                                                                                                                                                                                                 | Stable API across `@hookform/resolvers`, the API env schema, and shared schemas.                                                                    |
| 4   | API dev loop: one `tsc --watch` into `dist/`, plus `node --watch dist/main.js` and `node --watch dist/worker.js` (via `concurrently`). No Nest CLI, no ts-node.                                                                                      | Two `nest start --watch` processes would race on the same `dist/`. esbuild-based runners (tsx) don't emit decorator metadata, which breaks Nest DI. |
| 5   | TypeORM CLI runs against compiled JS (`dist/config/typeorm.config.js`); `migration:*` scripts build first. Entities and migrations are registered as explicit class lists (`database/entities/index.ts`, `database/migrations/index.ts`), not globs. | Avoids a ts-node dependency, keeps the CLI and app on identical code, and lets ts-jest load the same lists.                                         |
| 6   | Env: a single root `.env`. The API loads `apps/api/.env` then `../../.env` (dotenv, first wins). `next.config.ts` loads the root `.env` with `@next/env`.                                                                                            | One file for local dev, per the spec's single `.env.example`.                                                                                       |
| 7   | `.env.example` `JWT_SECRET` placeholder is 45 chars (spec's example was 29) so the `min(32)` rule passes out of the box. Production boot refuses the placeholder.                                                                                    | The spec says 32+; the example value violated it.                                                                                                   |
| 8   | Production env guard also refuses `COOKIE_SECURE=false`, `E2E_MIN_INTERVAL`, and the default `WEBHOOK_SIGNING_SECRET`.                                                                                                                               | Spec §4, §13.3, §15 checklist.                                                                                                                      |
| 9   | General Redis client (`REDIS` token) uses `maxRetriesPerRequest: 2`; BullMQ will get dedicated connections with `maxRetriesPerRequest: null` in Phase 3.                                                                                             | A `null` setting makes health pings hang forever while Redis is down.                                                                               |
| 10  | `/api/health` returns `200 {status:'ok',db:'up',redis:'up'}` or `503` with the same shape; each ping has a 2 s timeout.                                                                                                                              | Spec §11 (db + redis ping).                                                                                                                         |
| 11  | ESLint 9 flat config at the repo root (typescript-eslint, Next plugin and react-hooks for `apps/web`, Prettier last). `consistent-type-imports` is off for `apps/api` because Nest DI needs runtime class imports.                                   |                                                                                                                                                     |
| 12  | mailpit runs only with `docker compose --profile mail up -d`.                                                                                                                                                                                        | Spec marks it optional.                                                                                                                             |

## Phase 1

- **Tailwind pinned to 4.1.x.** 4.3 needs `require(esm)` (Node ≥ 20.19); 4.1 works on every Node 20.
- **Mock API (MSW).** `NEXT_PUBLIC_API_MOCKING=enabled` starts the service worker before the first render (`src/mocks/mock-provider.tsx`). `/api/health` and `/api/events/stream` are not mocked and pass through to the real API. Data resets on page reload.
- **`?mock=` switch** supports `empty`, `error` and `loading` (the spec lists the first two; `loading` keeps requests pending so skeletons can be inspected). Auth endpoints ignore it so the shell still renders.
- **Fixtures** are generated from a seeded PRNG: 30 days of checks per monitor (5-minute grid for the last 24 h, hourly before that), with incidents derived from outage windows using the real 2/2 rule, so numbers agree across endpoints.
- **`apiFetch` uses an absolute URL** (`window.location.origin + /api/...`), so the same client works under Vitest + MSW.
- **`/dev/ui`** is a dev-only component gallery (404 in production builds).
- **Sparkline** is plain SVG rather than Recharts; it renders in every table row.
- **Sidebar store** uses `skipHydration` and rehydrates after mount to avoid SSR hydration mismatches.
- **Monitors status filter** is a row of toggle buttons (`aria-pressed`) rather than a select: one click, visible state, and easier to test.
- **URL state:** filter, status and pagination changes `push` (back/forward restores them); typing in search uses `replace` so each keystroke doesn't add a history entry. Default values (`sort=name`, `page=1`, `range=24h`) are omitted from the URL.
- **Check now** (monitor details) polls the monitor every 2 s until `lastCheckedAt` changes, or for 15 s at most. Phase 5 replaces the polling with the SSE `monitor.checked` event.
- **Monitor form** uses a form-shaped schema (`monitor-form-schema.ts`): numbers as strings, timeout in seconds, headers as key/value rows. `toMonitorPayload` converts it to `CreateMonitorInput`, validated by the shared schema on the server.
- **Login/register `next` param** only accepts same-site relative paths (`safeNextPath`) to prevent open redirects.
- **Auth guard (Phase 1):** a 401 from `/auth/me` redirects through the api-client. `middleware.ts` was added in Phase 2 (see below).

## Phase 2

- **Initial migration is hand-written** with explicit names for every PK, FK, unique constraint and index, so they stay stable and readable. An integration test runs TypeORM's schema diff after migrating and fails if the entities and the migration disagree (i.e. `migration:generate` would produce anything).
- **DESC indexes** (`monitor_checks (monitor_id, checked_at DESC)`, `alert_deliveries (channel_id, created_at DESC)`) live only in the migration; the entities mark them `synchronize: false` because TypeORM can't express DESC.
- **Postgres enum types** are named in snake_case (`monitor_status`, `alert_event`, ...) and shared between tables (`alert_event` by `alert_channels.events[]` and `alert_deliveries.event`; `delivery_status` likewise).
- **`alert_deliveries.incident_id`** is `ON DELETE SET NULL` (the spec leaves it unspecified) and indexed, so delivery history survives incident removal and cascades stay fast.
- **`users.password_hash`** is `select: false` in the entity; the auth service selects it explicitly.
- **Integration tests** (`pnpm --filter api test:int`, files `*.int-spec.ts`) run against `<DATABASE_URL db>_test` on the same Postgres server, created on demand; `TEST_DATABASE_URL` overrides it. The helper refuses any database whose name doesn't end in `_test`, and each suite starts from an empty schema. CI can point `TEST_DATABASE_URL` at a service container.
- **Browser mocking during Phases 2–5:** `NEXT_PUBLIC_API_MOCKING=partial` (Part 3) sends implemented endpoints (auth, monitor CRUD) to the real API and keeps MSW for endpoints that arrive in later phases (dashboard, checks, metrics, incidents, alerts). `enabled` mocks everything; `disabled` mocks nothing.

### Part 2: auth and monitors API

- **Validation:** API DTOs use class-validator (spec §2) and take their limits and enums (`MONITOR_LIMITS`, `MONITOR_INTERVALS`, `FORBIDDEN_MONITOR_HEADERS`, ...) from `@pulsewatch/shared`, so values aren't duplicated. The web app keeps validating with the shared Zod schemas.
- **URL syntax** is checked with the WHATWG `URL` parser (same as the SSRF guard), not validator.js `isURL`, so numeric hosts like `http://2130706433/` reach the guard and get a 422 instead of a 400.
- **Auth guard** is a small custom `JwtAuthGuard` over `@nestjs/jwt` (no Passport). Tokens are HS256 with `{ sub, workspaceId }`; the cookie's `maxAge` matches `JWT_EXPIRES_IN`, which now must look like `30m`/`12h`/`7d`. Sessions are stateless: `GET /auth/me` returns 401 if the user was deleted, other routes trust the token until it expires. Changing the password does not revoke other sessions (post-MVP).
- **Login** verifies against a dummy argon2 hash when the email is unknown, so response time doesn't reveal which emails have accounts. Both cases return the same 401 message.
- **Rate limits:** 10/min on register, login, logout and `PATCH /auth/me`; `GET /auth/me` only has the global 300/min because the web app calls it on every load. Tracked by user id when logged in, else client IP. `/api/health` is not throttled.
- **SSRF pre-check** (`monitoring/safe-http/guard.ts`) uses an allow-list: an address must be ipaddr.js range `unicast` (after unwrapping IPv4-mapped IPv6). That blocks every range in spec §8.1 plus 6to4, Teredo and NAT64. Hostname rules apply before DNS.
  - With `ALLOW_PRIVATE_TARGETS=true`, private ranges are allowed but **cloud metadata addresses** (`169.254.169.254`, `100.100.100.200`, `fd00:ec2::254`) and the blocked hostnames stay blocked.
  - A host that doesn't resolve is a **400** on `url` ("Could not resolve the URL hostname"), not a 422.
- **Monitor ids** that aren't UUIDs return 404 (same as unknown or another workspace's).
- **List sorting:** `status` ascending puts the most urgent first (DOWN, PENDING, UP, PAUSED), matching the web mocks; `name` is case-insensitive; nulls sort last in both directions; ties break on name.
- **Resume** only changes a PAUSED monitor (to PENDING); otherwise it returns the monitor unchanged.
- **`expectedBodyContains: ""`** is stored as null.
- **Query logging:** TypeORM failed-query logs include parameters (password hashes), so they're on only in development.
- **Integration tests** boot the real `AppModule` with a fake DNS resolver (no network) and rate limiting off, except the test that checks 429. `jest.int.config.json` points `DATABASE_URL` at the `_test` database before any app code loads.
- **Seed** data is deterministic (seeded PRNG): one check every 5 minutes for 7 days per monitor, a resolved MAJOR incident on JSONPlaceholder about 2 days ago, and an open incident on "Orders API (staging)" (`httpbin.org/status/503`, so it stays down once Phase 3 runs real checks).

### Part 3: frontend on the real API

- **`partial` mocking** is the default in `.env.example`. MSW registers no handlers for auth, workspace and monitor CRUD, so those pass through to the API; `mocks/handlers/pending.ts` stands in for later-phase endpoints without inventing monitor data:
  - dashboard overview is computed from the real monitor list (24h figures for every range until Phase 4); response-time chart, recent incidents and latest checks are empty;
  - per-monitor checks, metrics and uptime are empty; incidents list is empty;
  - **Check now** returns 501 "Manual checks are not available yet" (shown as a toast) instead of pretending to queue a check;
  - alerts and the public status page stay fully mocked.
- **`middleware.ts`** only checks that the `pw_session` cookie exists on protected pages (redirect to `/login?next=...`). The API validates the token; an invalid one gets a 401 and the api-client redirects. Logged-in users aren't redirected away from `/login`, because a stale cookie would cause a redirect loop. The middleware is skipped when `NEXT_PUBLIC_API_MOCKING=enabled` (MSW can't set an httpOnly cookie). The web app assumes the default cookie name; change `SESSION_COOKIE` if `COOKIE_NAME` changes.
- **Duplicate email (409)** has no field `details`, so the register form shows it in the alert above the button, as spec §10.4 asks.

## Phase 3

Agreed before starting: the incident-engine stub flips DOWN/UP only after `INCIDENT_FAILURE_THRESHOLD` / `INCIDENT_RECOVERY_THRESHOLD` consecutive results (no incidents yet); check-now job ids include a 5-second bucket (§7.2, not the fixed id in §6.3), with `-` instead of `:` if BullMQ rejects colons; the processor re-checks PAUSED/deleted inside its locked transaction and never moves `last_checked_at` backwards; queues are registered with `@nestjs/bullmq`.

### Part 1: safe HTTP client

- **`undici` 6** (`request` + a per-check `Agent`), not global `fetch`: it gives the connect-level `lookup` needed to pin the IP. The Agent's `lookup` always answers with the first guard-validated address, while the URL keeps the hostname, so SNI, certificate checks and the Host header still use the real name (verified live against example.com, github.com and badssl.com).
- **Every hop** (first URL and each `Location`) goes through the guard, so redirects to private/metadata addresses or non-http protocols end the check with `BLOCKED_TARGET`. `303` switches to GET; other redirects keep the method. When `expectedStatus` is 3xx nothing is followed.
- **Timeout** (`AbortSignal.timeout(timeoutMs)`) covers the guard's DNS lookup, every hop and the body read. `responseTimeMs` is the time to the final response's headers (redirects included, body excluded); on errors it's the time until the failure.
- **Body** is read only when `expectedBodyContains` is set or the status was wrong (for the snippet), never for HEAD; reading stops at `CHECK_MAX_BODY_BYTES`. Body matching is case-sensitive: an exact substring of that prefix, or else the same comparison with whitespace and quote marks removed from both sides, so `success:true` and `"success": true` match `{"success":true}` (changed after a real monitor failed on that). Other punctuation, letters and digits must still match.
- **Headers:** `User-Agent: PulseWatch/1.0 (+https://pulsewatch.dev)` and `Accept: */*` by default; user headers are merged and may override those two, but Host and Content-Length are always dropped.
- **Diagnostics** (failures only): resolved IP, redirect chain, a small whitelist of response headers, and up to 1 KB of body. Error messages are capped at 500 characters.
- **The client never throws**: guard rejections, DNS, TLS, connection and timeout errors all become a `CheckOutcome`. Errors are classified by `code`, looking through undici's `UND_ERR_SOCKET` wrapper to the underlying cause.
- **Test seams:** the client takes its guard as a function, and `checkTarget` accepts `allowedPorts`, so tests can reach a local server on a random port with a real guard (and a strict one for the redirect-to-127.0.0.1 case) without network access.
- `SafeHttpClient` (Nest service) wires the client to `TargetGuardService` and `CHECK_MAX_REDIRECTS` / `CHECK_MAX_BODY_BYTES` for the Part 2 processor.

### Part 2: queue engine and worker

- **`@nestjs/bullmq` + BullMQ 5.** `QueuesModule.forRoot('producer' | 'worker')` builds the connection from `REDIS_URL`: the worker uses `maxRetriesPerRequest: null` (required for blocking connections); the API fails fast (`maxRetriesPerRequest: 1`, no offline queue, 2 s connect timeout) so HTTP requests never hang on Redis. `BULLMQ_PREFIX` (default `bull`) namespaces the keys; integration tests use `pw-test`.
- **Schedulers** are `monitor:<id>` with `every: interval`. BullMQ runs an `every` scheduler's first job immediately, so create/resume only upsert (an extra `runNow` would check twice). Re-upserting an unchanged schedule adds nothing, which is why worker restarts don't duplicate schedulers. Update re-upserts only when the interval or URL changed (and the monitor isn't paused), which also runs a check right away.
- **Removing a scheduler leaves an already-queued job**; the processor skips paused/deleted monitors, so it's harmless.
- **Scheduler calls in the API are best effort** (2 s timeout, logged on failure): Postgres is the source of truth and the reconcile job repairs drift within 10 minutes. Delete still removes the scheduler first, then the row, as §6.3 says.
- **Check-now** returns 202 and enqueues `check-now-<id>-<5 s bucket>` (BullMQ rejects `:` in custom ids). Unlike scheduling, a Redis failure here is a 503. Paused monitors get 409. The 5/min-per-monitor limit is a Redis counter (`rl:check-now:<id>:<minute>`), so it holds across API instances.
- **Processor:** loads the monitor (missing/paused → drop scheduler), runs `SafeHttpClient`, then one transaction with `SELECT ... FOR UPDATE` on the monitor: re-checks missing/paused (discarding the in-flight result), inserts the check (diagnostics only for failures), and updates last-check fields and streaks. `checked_at` is when the request started. If a newer check already updated the monitor (overlapping slow checks), the older row is kept but doesn't touch the monitor.
- **Incident engine stub** (`applyCheckResult`): DOWN after `INCIDENT_FAILURE_THRESHOLD` consecutive failures; any success marks PENDING/UP monitors UP, but DOWN needs `INCIDENT_RECOVERY_THRESHOLD` consecutive successes. Maintains `first_failure_at` (new migration). No incidents yet.
- **Maintenance queue:** `reconcile-schedulers` every 10 minutes plus a one-off job at every worker boot; `purge-checks` at `0 3 * * *` **UTC**, deleting in batches of 10,000 (TODO for an hourly rollup table). Reconcile leaves correct schedulers untouched, fixes wrong intervals, and removes schedulers of paused/deleted monitors.
- **Worker tests** compile `WorkerModule` without starting it (processors called directly, deterministic), plus one end-to-end suite that starts real BullMQ workers (boot reconcile + check-now within seconds). The worker-side SSRF test uses the real client with a fake resolver mapping a public name to 127.0.0.1.

### Part 3: checks API, frontend and acceptance

- **`GET /monitors/:id/checks`** is newest first (`checked_at DESC, id DESC`, so ties are stable across pages) with the usual `page`/`limit` plus optional `result`, `from` and `to` filters. The list omits `diagnostics`; **`GET /monitors/:id/checks/:checkId`** includes them. Both 404 when the monitor isn't in the caller's workspace or an id isn't a UUID, so other workspaces' ids aren't revealed.
- **Frontend:** the `partial` MSW mode no longer mocks check-now, the checks list or check detail; those requests now reach the real API. The UI needed no changes because it already used the Phase 2 contract.
- **Live acceptance** (dev stack, throwaway account, removed afterwards):
  - `https://example.com/` every 30 s: first check immediately, then one every 30 s, and the monitor goes UP.
  - A second worker booting (and running reconcile) leaves one scheduler and one check per interval.
  - Paused: no checks for 40 s, and check-now returns 409. Resume checks again immediately.
  - Check-now: a new check about 0.8 s after the request.
  - Creating `http://127.0.0.1/…` or `http://localtest.me/` returns 422.
  - A monitor whose host resolves to loopback only after creation (URL changed in the DB) is recorded as `BLOCKED_TARGET` by the worker.

## Phase 4

### Part 1: per-monitor metrics and uptime API

- **`GET /monitors/:id/metrics?range=1h|24h|7d|30d`** (default `24h`, others 400) and **`GET /monitors/:id/uptime`**, workspace-scoped like the checks endpoints (404, including non-UUID ids). SQL lives in `checks/metrics.service.ts`; range and bucket config in `checks/ranges.ts` (reused by the dashboard in Part 2).
- **Buckets are aligned to the Unix epoch** (`date_bin(bucket, checked_at, TIMESTAMPTZ 'epoch')`), not to `now - range` as in the spec's example, so bucket edges don't move between refetches. The window is the `range / bucket` buckets ending with the one containing now (60 × 1 min, 96 × 15 min, 84 × 2 h, 120 × 6 h), so it covers between range minus one bucket and the full range. The summary numbers use the same window, so they always agree with the series.
- **Every bucket is returned** (`generate_series`), empty ones as `avgMs: null, maxMs: null, failures: 0`, so charts show gaps instead of joining across downtime.
- **Latency stats (avg, min, max, p95, per-bucket avg/max) only use checks that got a response** (`http_status IS NOT NULL`). Timeouts, DNS/TLS/connection errors and blocked targets only record time-to-failure; they still count in uptime and `failures`. A 503 did respond and is included. Averages and p95 are rounded to whole ms.
- **Uptime** = `round(100 * successes / total, 2)`, `null` without checks. `last24h/7d/30d` are rolling windows ending now (`last24h` equals `MonitorDto.uptimePercentage`). `daily` is 90 **UTC** days ending today (today partial), oldest first; days without checks are `{ uptimePercentage: null, checks: 0 }`. Retention caps real data at 30 days, so older bars stay grey until the hourly rollup exists.
- `METRICS_RANGES` and `DASHBOARD_RANGES` are now exported from `@pulsewatch/shared`.
- The web app's `partial` mocks still answer metrics and uptime until Part 3.

### Part 2: dashboard API and seed

- **`/dashboard/overview?range=24h|7d|30d`** (default `24h`; `1h` is per-monitor only, so 400): monitor counts by current status (PENDING only counts toward the total), open incidents, and uptime % plus average response time over the range.
- **Workspace numbers pool every check** in the range (`successes / total` across all monitors), rather than averaging each monitor's percentage, so a monitor checked every 30 s weighs more than an hourly one, and the number matches a plain SQL count. Average response time uses the same "got a response" rule as the per-monitor metrics.
- **`/dashboard/response-times?range=`**: avg and p95 per bucket across all monitors, in the same epoch-aligned, gap-filled buckets as the per-monitor series.
- **`/dashboard/recent-incidents?limit=`** (default 5) is most recently started first; **`/dashboard/latest-checks?limit=`** (default 10) is newest first, ties broken by id. Both limits are 1–50 (400 otherwise). Latest checks takes the newest `limit` per monitor via the index, then merges.
- **p95 is rounded half away from zero** (`percentile_cont(...)::numeric` before `round`); `round(double)` in Postgres rounds half to even.
- `toIncidentItem` lives in `incidents/incident-item.ts` so Phase 5's incidents API can reuse it.
- **Seed:** 30 days of checks every 5 minutes (8,640 per monitor), the maximum retention, so every range has data. Run it with `pnpm --filter api seed`; it only replaces the demo account.
- **Acceptance test** (`dashboard/seeded-numbers.int-spec.ts`): seeds at a fixed clock, then compares every metrics, uptime and dashboard result with values computed in plain JS from the raw rows, using the bucket sizes copied from the spec's table, not the services' SQL.

### Part 3: frontend on real data and acceptance

- **`partial` MSW mode now only mocks incidents** (Phase 5), alerts and the public status page. Metrics, uptime and all dashboard endpoints go to the real API.
- **Chart gaps vs joined lines.** The API returns every bucket, so the time axis is evenly spaced. On the monitor page the line breaks at empty buckets only when the monitor's interval is no longer than the bucket size (e.g. a 60 s monitor on the 24h view), where an empty bucket is a real gap such as a pause. Otherwise (a 5-minute monitor on the 1h view, where most 1-minute buckets are empty by design) the line joins across them. The dashboard mixes intervals, so it always joins. Bucket sizes are `METRICS_BUCKET_SECONDS` in `@pulsewatch/shared`, used by both the API and the web app.
- **Empty states** now check for data, not for an empty series (the series is never empty any more): the monitor chart uses `totalChecks === 0`, the dashboard chart "every bucket has no response time".
- **Range changes:** the previous range's data stays on screen, dimmed, until the new range loads, and keeps its own axis labels (from the response's `range` on the monitor page, from the last loaded range on the dashboard).
- **UTC days in the uptime bar** are formatted as calendar dates (`formatDay`) and labelled "(UTC)". `new Date('YYYY-MM-DD')` is UTC midnight, which showed the previous day west of UTC.
- **Live check** (dev stack, re-seeded demo account, requests through the Next.js proxy as the browser makes them): every metrics, uptime and dashboard endpoint returned populated data for all ranges; the dashboard and monitor pages rendered for each range. Range ↔ URL sync and back/forward are covered by the existing `?range=` component tests; a browser run comes with Playwright in Phase 6.

## Phase 5

### Part 1: incident engine, incidents API and pages

- **Engine** (`monitoring/incident-engine.service.ts`): `planCheckResult` is the pure decision from spec §9 (unit-tested with the spec's sequences); `IncidentEngine.evaluate` writes it inside the check processor's transaction, with the monitor row locked, and returns the status change plus an `OPENED`/`RESOLVED` transition for Part 2's alerts.
- **Times are check times:** `startedAt` is the streak's first failed check, `resolvedAt` the check that reached the recovery threshold, so `durationSeconds` is exact. Timeline events use the time of the check that caused them.
- **Cause** is the streak's **first** error message (looked up from that check), used for the incident and its CHECK_FAILED and INCIDENT_OPENED events.
- **Severity** escalates MINOR → MAJOR on a failure more than 15 minutes after the start, as in the spec. There is no event type for it, so it adds no timeline event.
- **Pausing resolves an open incident** in the same transaction as the status change, with an INCIDENT_RESOLVED event "Resolved: monitor paused" (`metadata.reason = 'paused'`) and no recovery alert, so paused monitors don't keep incidents open forever.
- **Phase 3/4 data heals itself:** a DOWN monitor without an incident opens one on its next failure (started at its stored `first_failure_at`) and goes UP on its next success. The Phase 3 stub's "DOWN needs 2 successes" rule now applies only to resolving an incident.
- **`GET /incidents`** is newest first (`started_at DESC, id DESC`) with `status`, `monitorId` (UUID, else 400) and `from`/`to` on `started_at`. **`GET /incidents/:id`** adds `checksDuring`: failed checks from start to resolve (or now), newest first, at most 50. **`GET /incidents/:id/events`** is oldest first; events written together share a timestamp, and the `incident_event_type` enum is declared in lifecycle order, so `ORDER BY created_at, event_type` keeps them in the right order.
- **Web:** `/incidents` (All/Open/Resolved tabs in `?status=`, page in `?page=`, durations of open incidents count every second) and `/incidents/[id]` (summary, timeline, failed checks opening the existing diagnostics sheet). `partial` mocking now only covers alerts and the public status page.
- **Live check** (dev stack, throwaway account): a monitor expecting 201 from example.com opened an incident at its second failure (31 s), resolved 2 successes after the fix (duration 90 s, first failure → second success), and a second incident was resolved by pausing.

### Part 2: alerts

- **Channels API** (`/alerts/channels`): at most 20 per workspace (400 after that), oldest first, not paginated. EMAIL destinations must be valid addresses (stored lowercased); WEBHOOK destinations must be `https://` URLs that pass the same SSRF pre-check as monitors (422 on the `destination` field). The type can't be changed. Deleting a channel deletes its history.
- **Outbox instead of enqueue-only.** When the check processor's transaction opens or resolves an incident (and the monitor has `alertsEnabled`), it inserts one PENDING `alert_deliveries` row per enabled channel subscribed to the event, in the same transaction. After commit they are queued on `notifications` with the **delivery id as the job id** (job data `{ deliveryId }`, not the spec's `{ channelId, event, incidentId }`). The 10-minute reconcile job re-queues deliveries still PENDING after 10 minutes without a job (a crash between commit and enqueue), and marks FAILED those whose job already gave up. So an alert is never silently lost, and queuing twice sends once.
- **Retries:** 5 attempts in total (spec §7.1 `attempts: 5`), exponential backoff from `ALERT_RETRY_DELAY_MS` (default 10 s: 10, 20, 40, 80 s), so a dead endpoint is FAILED about 2.5 minutes after the first try. Between attempts the delivery stays PENDING with the latest error and response code. Blocked targets (SSRF guard) and Resend 4xx responses other than 429 fail at once, since retrying can't help.
- **Timeline:** `ALERT_DISPATCHED` on success at **any** attempt (the spec says the first; a retried success would otherwise leave no trace), `ALERT_FAILED` on final failure. Both carry `{ channelId, channelName, channelType, deliveryId, attempt }`. The channel's `last_delivery_status/at` are updated in the same transaction.
- **Webhooks** go through `safeHttpPost`: the same guard and pinned connection as checks, 5 s timeout, **no redirects** (a 3xx is a failure), any 2xx is success. Headers: `Content-Type`, `X-PulseWatch-Event`, `X-PulseWatch-Signature: sha256=<HMAC-SHA256 of the exact body>` and `X-PulseWatch-Delivery` (the delivery id, so receivers can de-duplicate).
- **Email** goes through Resend's HTTP API with `fetch` (no SDK). Without `RESEND_API_KEY` the email is logged by the worker and counts as sent.
- **Test sends** (`POST /alerts/channels/:id/test`, 202, at most 5 per channel per minute) create a delivery with the new `is_test` column, use sample monitor/incident data (`"test": true` in webhook payloads, "[PulseWatch test]" in email subjects), and are sent even when the channel is disabled or unsubscribed. Real alerts for a channel disabled after they were created are dropped quietly.
- **Web:** `/alerts` with channel cards (webhook URLs masked to the host: `hooks.slack.com/…`), an add/edit dialog whose destination validation follows the type, an enable switch and delete that update instantly and roll back with a toast, Test (toast, then the history refetches after 3 s) and a paginated history sheet. `partial` mocking now only covers the public status page.
- **Live check** (dev stack, throwaway account): a private webhook URL was rejected (422); a test email was sent; when an incident opened, the email and an httpbin echo webhook were sent within a second and appeared on the timeline; recovery alerts followed when it resolved; a webhook to `httpbin.org/status/503` was tried 5 times with the real 10 s backoff and marked FAILED (`HTTP 503`) with an `ALERT_FAILED` event.

### Part 3: live updates (SSE)

- **Transport: through the Next.js rewrite** (`/api/events/stream` on the web origin, same-origin cookie). Tested before building the client: events published to Redis reached `curl` through `:3000` in the same millisecond window as directly from `:4000` (about 35 ms after publish), so the direct-CORS fallback from spec §6.2 isn't needed. Measured on `next dev`; the stream sends `Cache-Control: no-cache, no-transform` (gzip middleware skips `no-transform`) and `X-Accel-Buffering: no` (nginx), but **re-check on the production host** before launch.
- **Publishing** (`realtime/event-publisher.service.ts`): `PUBLISH` to `pw:events:{workspaceId}` with `{ event, data }`, **after** the DB commit, best effort (2 s timeout, failures logged, never fail the caller). The worker publishes per check in this order: `monitor.checked`, then `monitor.status_changed`, then `incident.opened`/`incident.resolved`. A stale (out-of-order) or skipped check publishes nothing. The API also publishes on **pause/resume** (`status_changed`, plus `incident.resolved` when pausing closed an incident), since the spec says every status change pushes an event. `IncidentTransition` now carries the incident title for `incident.opened`.
- **Fan-out** (`realtime/event-bus.service.ts`): one lazily created subscriber connection per API instance (`maxRetriesPerRequest: null`, so (un)subscribes wait out a Redis outage and ioredis re-subscribes after it), subscribed only to workspaces with an open stream, and an in-memory map workspace → streams. Unknown event names and malformed messages are dropped.
- **Endpoint** (`GET /api/events/stream`, cookie auth via the global guard): `: connected` immediately (so proxies commit to streaming and `EventSource` fires `open`), `: ping` every 25 s, **at most 5 streams per user per API instance** (429 after that), clients more than 1 MB behind are dropped, and the stream **closes when the session JWT expires** after sending `session.expired` (a control event in `@pulsewatch/shared`, not published by the worker). Logout is stateless (it only clears the cookie), so an open stream lives until the JWT's `exp`. On shutdown all streams are closed first, so `app.close()` doesn't hang.
- **Client** (`features/realtime/`): `useEventStream` is mounted once in the app shell and drives the topbar `LiveIndicator`. It closes the `EventSource` on any error and reconnects itself after 1, 2, 5, then 10 s (the browser's own retry would ignore our delays and loop on a 401/429); the delay resets after a successful open, and after a gap it refetches monitors, dashboard and incidents because events may have been missed. `session.expired` stops it for good and re-checks `/auth/me`, whose 401 sends the user to `/login`. It doesn't connect in fully mocked mode.
- **Cache updates** (`applyLiveEvent`, spec §10.3): `monitor.checked` patches the monitor in its detail cache and every cached list page (never with a result older than the cached `lastCheckedAt`) and refetches that monitor's checks and metrics plus the dashboard's latest checks; `status_changed` patches the status, refetches the dashboard overview and the monitor's uptime, and toasts "<name> is DOWN" (red) or "<name> recovered" (green, only DOWN → UP), so pause/resume and a new monitor's first UP are silent; incident events refetch incidents, recent incidents, the overview and the monitor (its open-incident banner). Only queries on screen refetch.
- **Check now** waits for the `monitor.checked` event (it patches `lastCheckedAt`, which the header already watches) with the 15 s cap; the details page polls every 2 s only while the stream is down.
- **Tests never send real email:** `int-setup.ts` blanks `RESEND_API_KEY`, because the integration tests load the developer's `.env`.
- **Live check** (dev stack, throwaway account, all through `:3000`): a monitor on `httpbin.org/status/503` produced `monitor.checked`, `status_changed` PENDING → DOWN and `incident.opened` together at its second failure; after switching to `/status/200`, the first success kept it DOWN, the second sent `status_changed` DOWN → UP and `incident.resolved` (54 s); pausing sent `status_changed` UP → PAUSED. Pings arrived every 25 s.

## After Phase 5

### POST monitors

- **Methods:** GET, HEAD and **POST** (`MONITOR_METHODS`; the `method` column was already `varchar(10)`, so only a new nullable `monitors.request_body text` column was needed). Bodies are at most 10,000 characters.
- **Body only for POST:** for GET and HEAD the API stores `requestBody` as null, even if one is sent, and switching a monitor away from POST clears it. An empty body is null; a POST without a body is sent with `Content-Length: 0`.
- **Content-Type:** a user `Content-Type` header wins. Otherwise a body that parses as JSON is sent as `application/json`, anything else as `text/plain; charset=utf-8`.
- **Redirects follow the Fetch rules:** a 303, or a 301/302 after a POST, continues as a GET without the body; 307/308 repeat the POST with the same body. Every hop still goes through the SSRF guard.
- POST checks run on every interval, so the form warns to use an endpoint that is safe to call repeatedly.
- **Live check** (dev stack, throwaway account): a POST monitor on `httpbin.org/post` whose expected body was the echoed marker from its request body succeeded on its first check (200).

## Phase 6

### Part 1: public status page

- **Endpoint** (`public/`, `GET /api/public/status/:slug`, `@Public()`): 404 "Status page not found" for an unknown slug, a disabled page or a malformed slug (anything other than lowercase letters, digits and single hyphens, up to 60 characters; checked before touching Redis or the database). The response is built field by field, so only monitor **names**, status, uptime and incident title/status/severity/times reach the page: no URLs, headers, ids, causes or slug. An integration test checks the raw JSON for each of these.
- **Which monitors:** only those with `show_on_status_page`, oldest first; incidents of hidden monitors are left out too. Paused monitors are listed (as "Paused").
- **Overall status** counts monitors that are **not paused**: every one DOWN is OUTAGE, some DOWN is DEGRADED, otherwise (also with no monitors) OPERATIONAL. PENDING counts as not down. The MSW mock follows the same rule.
- **Uptime:** the same 90 UTC days as `GET /monitors/:id/uptime` (today partial, days without checks are `null`), and `uptime90d` pools every check in that window. Retention keeps 30 days, so older bars stay grey until hourly rollups exist.
- **Incidents:** every open incident (newest first), then incidents **resolved** in the last 14 days, newest resolution first, at most 50. Going by resolution time means a long outage that just ended still shows.
- **Cache:** Redis `pw:status:{slug}`, 30 s TTL. "Not found" is cached too (as `null`), so random slugs can't hammer the database. Renaming the workspace or turning its page on or off clears the key straight away; other changes (monitor renamed, hidden or deleted) show within 30 s. The cache is best effort: when Redis is slow (1 s timeout) or down, the page is built from the database. The response also sends `Cache-Control: public, max-age=30`.
- **Page** (`app/status/[slug]`): a server component with `revalidate = 30`. It fetches `${API_INTERNAL_URL}/api/public/status/:slug` on the server, so the browser never calls the API. If the API fails during a revalidation, Next keeps serving the last good page; a first render with the API down shows the error page. Order: banner, active incidents (only when there are any), services with a 90-day UptimeBar and uptime %, then past incidents. Times are shown in **UTC**, because one cached render serves every visitor. A status-page 404 page doesn't say whether the slug is unknown or disabled.
- **Settings:** the settings page was still a placeholder, so this part adds the **workspace card** from spec §10.4: name, the public status page switch (it shows the requested state while saving and reverts with a toast on failure), and the read-only address with copy and open buttons. The profile and password forms are still missing.
- **`partial` mocking removed:** the API now serves every endpoint. `NEXT_PUBLIC_API_MOCKING` is `enabled` or `disabled`; an old `partial` value means `disabled`. The status page renders on the server, so it needs the API even with `enabled`.
- **Live check** (dev stack, existing data, read-only): `/api/public/status/<slug>` returned 4 monitors with 90 days each and 4 recent incidents, with no URLs in the body (37 ms, then 2 ms from cache); `/status/<slug>` on `:3000` rendered "All systems operational"; unknown slugs got 404 from both.

### Part 2: SSL expiry

- **Reader** (`monitoring/ssl/cert-reader.ts`): the URL goes through the same SSRF guard as checks, and the TLS socket is pinned to the validated address with the hostname as SNI (none for IP literals). It reads `valid_to`, sends nothing and closes, with a 10 s timeout. **Untrusted certificates are accepted** (`rejectUnauthorized: false`): only the date is used, and an expired or self-signed certificate is exactly what should be reported.
- **Job** `ssl-scan` on the `maintenance` queue, cron `0 */6 * * *` UTC: every https monitor that isn't paused, 10 at a time. The API also queues a one-off scan (`{ monitorId }`) **when an https monitor is created or its URL changes**, so the expiry shows within seconds instead of up to 6 hours. A URL change clears the old expiry and threshold straight away. If the reading belongs to a URL that changed mid-scan, it is thrown away.
- **Failed reads keep the last known expiry.** Outages are already covered by checks and incidents. A monitor that is no longer https has both columns cleared.
- **Thresholds** (`ssl-thresholds.ts`, `monitors.ssl_alerted_threshold`): `daysLeft` is whole days, rounded down. The threshold is the lowest of 14, 7 and 1 reached (0 or negative counts as 1). An alert is sent only when that is lower than the last one alerted, so each fires once. A certificate first seen with 3 days left sends one alert (the 7-day one), not three. A **later expiry date (renewal)** or more than 14 days left clears the history, so the next certificate is alerted again. Monitors with alerts off still have the threshold tracked, so turning alerts on doesn't replay old ones.
- **Deliveries without an incident:** `alert_deliveries` gained `monitor_id` (cascade on monitor delete) and `metadata jsonb` (`{ ssl: { expiresAt, daysLeft } }`). Incident alerts now set `monitor_id` too, and the migration fills it in for existing rows. `AlertDeliveryDto` has `monitorId`. SSL alerts use the same outbox as incident alerts (written in the scan's transaction, queued after commit, re-queued by maintenance), with the same retries and history. They add nothing to any incident timeline.
- **Content:** email subject `🟡 [PulseWatch] <name>: SSL certificate expires in 7 days` (also "expires in 1 day", "expires today", "has expired"), with the expiry date, days left and a link to `/monitors/:id`. The **webhook payload adds `ssl: { expiresAt, daysLeft }`** with `incident: null`; incident webhooks are unchanged (no `ssl` key). Test sends for a channel subscribed only to SSL now use a sample certificate instead of a sample incident.
- **Web:** an SSL chip in the monitor details header for https monitors: "SSL 41 days left", amber under 14 days, red under 7 or expired, "SSL not checked yet" before the first reading. The tooltip shows the exact expiry date.
- **Tests:** the reader runs against a local TLS server with a throwaway certificate made by `openssl` during the test (no private key in the repo; skipped where openssl is missing).
- **Live check:** the compiled reader read httpbin.org (41 days left), example.com, `expired.badssl.com` (expired 2015) and `self-signed.badssl.com`; loopback and private addresses were blocked. On the dev stack, a throwaway account's https monitor had its expiry about 2 s after creation, and switching it to http cleared it. The account was deleted afterwards.

## Open

- **SSE on the production host:** verified through the `next dev` rewrite only. If the host buffers it, point the `EventSource` at the API domain with `withCredentials: true` and a `SameSite=None; Secure` cookie on the shared parent domain (spec §6.2).
