# PulseWatch

API uptime and latency monitoring. The full build spec is in [plan.md](plan.md); decisions it leaves open are in [docs/DECISIONS.md](docs/DECISIONS.md).

## Layout

```
apps/web          Next.js 15 (App Router), Tailwind v4, shadcn/ui, TanStack Query
apps/api          NestJS 10: HTTP API (src/main.ts) and worker (src/worker.ts)
packages/shared   enums, zod schemas, response types, SSE event names
packages/tsconfig shared tsconfig bases
```

## Getting started

Requires Node 20+, pnpm 10, and Docker.

```bash
pnpm install
cp .env.example .env
docker compose up -d                 # postgres:5432, redis:6379 (add --profile mail for mailpit)
pnpm --filter api migration:run
pnpm --filter api seed               # demo@pulsewatch.dev / Password123
pnpm dev                             # web :3000, api :4000, worker
```

Open http://localhost:3000 and log in with the demo account (or register).

`NEXT_PUBLIC_API_MOCKING` controls the browser mocks (MSW):

| Value      | Behaviour                                                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `disabled` | Default. No mocks; everything uses the real API.                                                                                                                                |
| `enabled`  | Browser requests mocked; no API or database needed. `?mock=empty\|error\|loading` switches states. The public status page is rendered on the server, so it still needs the API. |

## Scripts

| Command                                                               | What it does                                 |
| --------------------------------------------------------------------- | -------------------------------------------- |
| `pnpm dev`                                                            | shared (watch) + web + api + worker          |
| `pnpm build`                                                          | builds every package                         |
| `pnpm lint` / `pnpm typecheck` / `pnpm test`                          | run across the workspace via turbo           |
| `pnpm test:int`                                                       | API integration tests (`<db>_test` database) |
| `pnpm --filter api seed`                                              | (re)create the demo account and data         |
| `pnpm --filter api start:api` / `start:worker`                        | run the built API / worker                   |
| `pnpm --filter api migration:generate src/database/migrations/<Name>` | generate a migration from entity changes     |
