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
pnpm dev                             # web :3000, api :4000, worker
```

Open http://localhost:3000. The home page calls `GET /api/health` through the Next.js rewrite and shows API, PostgreSQL and Redis status.

## Scripts

| Command                                                               | What it does                             |
| --------------------------------------------------------------------- | ---------------------------------------- |
| `pnpm dev`                                                            | shared (watch) + web + api + worker      |
| `pnpm build`                                                          | builds every package                     |
| `pnpm lint` / `pnpm typecheck` / `pnpm test`                          | run across the workspace via turbo       |
| `pnpm --filter api start:api` / `start:worker`                        | run the built API / worker               |
| `pnpm --filter api migration:generate src/database/migrations/<Name>` | generate a migration from entity changes |
