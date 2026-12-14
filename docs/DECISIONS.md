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
- **Auth guard (Phase 1):** a 401 from `/auth/me` redirects through the api-client. `middleware.ts` arrives in Phase 2.

## Phase 2

- **Initial migration is hand-written** with explicit names for every PK, FK, unique constraint and index, so they stay stable and readable. An integration test runs TypeORM's schema diff after migrating and fails if the entities and the migration disagree (i.e. `migration:generate` would produce anything).
- **DESC indexes** (`monitor_checks (monitor_id, checked_at DESC)`, `alert_deliveries (channel_id, created_at DESC)`) live only in the migration; the entities mark them `synchronize: false` because TypeORM can't express DESC.
- **Postgres enum types** are named in snake_case (`monitor_status`, `alert_event`, ...) and shared between tables (`alert_event` by `alert_channels.events[]` and `alert_deliveries.event`; `delivery_status` likewise).
- **`alert_deliveries.incident_id`** is `ON DELETE SET NULL` (the spec leaves it unspecified) and indexed, so delivery history survives incident removal and cascades stay fast.
- **`users.password_hash`** is `select: false` in the entity; the auth service selects it explicitly.
- **Integration tests** (`pnpm --filter api test:int`, files `*.int-spec.ts`) run against `<DATABASE_URL db>_test` on the same Postgres server, created on demand; `TEST_DATABASE_URL` overrides it. The helper refuses any database whose name doesn't end in `_test`, and each suite starts from an empty schema. CI can point `TEST_DATABASE_URL` at a service container.
- **Browser mocking during Phases 2–5:** `NEXT_PUBLIC_API_MOCKING=partial` (Part 3) sends implemented endpoints (auth, monitor CRUD) to the real API and keeps MSW for endpoints that arrive in later phases (dashboard, checks, metrics, incidents, alerts). `enabled` mocks everything; `disabled` mocks nothing.

## Open

- **SSE transport** (spec §6.2): default plan is to stream through the Next.js rewrite. Revisit if the hosting platform buffers it.
