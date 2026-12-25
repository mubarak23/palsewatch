# syntax=docker/dockerfile:1.7
#
# API and worker images, built from the monorepo root (the API needs packages/shared):
#   docker build -f apps/api/Dockerfile --target api    -t pulsewatch-api .
#   docker build -f apps/api/Dockerfile --target worker -t pulsewatch-worker .
# Both targets hold the same files and differ only in the command. `api` is the last stage,
# so a build without --target produces it. Commands available in the image:
#   node dist/main.js        API
#   node dist/worker.js      worker
#   node dist/combined.js    API + worker in one process (Render free plan, render.yaml)
#   npm run migration:deploy compiled migrations (no build tools needed)

ARG NODE_IMAGE=node:20-slim

FROM ${NODE_IMAGE} AS build
RUN npm install -g pnpm@10.14.0
WORKDIR /repo
# Husky's git hooks have no place in an image build.
ENV HUSKY=0

# Manifests first, so the dependency layer is cached until a lockfile or package.json changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
COPY packages/tsconfig packages/tsconfig
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter "api..."

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @pulsewatch/shared build && pnpm --filter api build

# Production dependencies only (shared is copied in as a real package, not a symlink).
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm --filter api deploy --prod --legacy /out \
    && rm -rf /out/dist && cp -r apps/api/dist /out/dist \
    && rm -rf /out/src /out/test /out/tsconfig*.json /out/jest*.json /out/Dockerfile

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Files stay owned by root, so the app (running as `node`) cannot modify its own code.
COPY --from=build /out ./
USER node

FROM runtime AS worker
CMD ["node", "dist/worker.js"]

FROM runtime AS api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["node", "-e", "const p=process.env.API_PORT||process.env.PORT||4000;fetch('http://127.0.0.1:'+p+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
