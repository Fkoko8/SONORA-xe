# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack prepare pnpm@12.3.4 --activate \
    && pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN corepack prepare pnpm@12.3.4 --activate \
    && pnpm build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# Include the migration runner and SQL files so the VPS deploy job can apply
# additive schema changes using the same DATABASE_URL as the running service.
COPY --from=builder --chown=nextjs:nodejs /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=builder --chown=nextjs:nodejs /app/db ./db
# Next standalone tracing does not include packages referenced only by the
# separately copied migration CLI. Make the Neon driver resolvable at runtime.
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/.pnpm/@neondatabase+serverless@1.2.0/node_modules/@neondatabase/serverless ./node_modules/@neondatabase/serverless

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
