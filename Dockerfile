# syntax=docker/dockerfile:1

FROM node:22-alpine AS build
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY server/package.json server/
COPY client/package.json client/
COPY desktop/package.json desktop/
RUN npm ci
COPY . .
ARG VITE_API_URL=""
ARG VITE_BASEMAP_TILES
ARG VITE_BASEMAP_ATTRIBUTION
ENV VITE_API_URL=$VITE_API_URL VITE_BASEMAP_TILES=$VITE_BASEMAP_TILES VITE_BASEMAP_ATTRIBUTION=$VITE_BASEMAP_ATTRIBUTION
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production ELECTRON_SKIP_BINARY_DOWNLOAD=1
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY server/package.json server/
COPY client/package.json client/
COPY desktop/package.json desktop/
RUN npm ci --omit=dev --workspace server && npm cache clean --force
COPY --from=build /app/server/dist server/dist
COPY server/migrations server/migrations
COPY --from=build /app/client/dist client/dist
RUN mkdir -p /data/cache && chown node:node /data/cache
ENV PORT=4000 \
    STATIC_DIR=/app/client/dist \
    MIGRATIONS_DIR=/app/server/migrations
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["sh", "-c", "node server/dist/bin/migrate.js && node server/dist/index.js"]
