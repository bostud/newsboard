# Збирається з кореня репозиторію: docker build -f apps/web/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @news/web --include-workspace-root
COPY packages/core packages/core
COPY apps/web apps/web
# Порожні значення = типові з apps/web/lib/config.ts. Виняток — NEXT_PUBLIC_API_URL:
# порожній означає той самий origin (/api/...), як на VPS; docker-compose.yml
# локально передає http://localhost:4000.
ARG NEXT_PUBLIC_API_URL=
ARG NEXT_PUBLIC_POSTS_LIMIT=
ARG NEXT_PUBLIC_COLUMN_POSTS_LIMIT=
ARG NEXT_PUBLIC_RELATED_REFRESH_SECONDS=
ARG NEXT_PUBLIC_MAP_TILES_URL=
ARG NEXT_PUBLIC_MAP_ATTRIBUTION=
ARG NEXT_PUBLIC_MAP_CENTER=
ARG NEXT_PUBLIC_MAP_ZOOM=
ARG NEXT_PUBLIC_GRAPH_POSTS_LIMIT=
ARG NEXT_PUBLIC_GRAPH_TICK_SECONDS=
ARG NEXT_PUBLIC_GRAPH_RANGE_MINUTES=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_POSTS_LIMIT=$NEXT_PUBLIC_POSTS_LIMIT \
    NEXT_PUBLIC_COLUMN_POSTS_LIMIT=$NEXT_PUBLIC_COLUMN_POSTS_LIMIT \
    NEXT_PUBLIC_RELATED_REFRESH_SECONDS=$NEXT_PUBLIC_RELATED_REFRESH_SECONDS \
    NEXT_PUBLIC_MAP_TILES_URL=$NEXT_PUBLIC_MAP_TILES_URL \
    NEXT_PUBLIC_MAP_ATTRIBUTION=$NEXT_PUBLIC_MAP_ATTRIBUTION \
    NEXT_PUBLIC_MAP_CENTER=$NEXT_PUBLIC_MAP_CENTER \
    NEXT_PUBLIC_MAP_ZOOM=$NEXT_PUBLIC_MAP_ZOOM \
    NEXT_PUBLIC_GRAPH_POSTS_LIMIT=$NEXT_PUBLIC_GRAPH_POSTS_LIMIT \
    NEXT_PUBLIC_GRAPH_TICK_SECONDS=$NEXT_PUBLIC_GRAPH_TICK_SECONDS \
    NEXT_PUBLIC_GRAPH_RANGE_MINUTES=$NEXT_PUBLIC_GRAPH_RANGE_MINUTES \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w @news/web

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
