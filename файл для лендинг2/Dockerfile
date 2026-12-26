# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json vite.config.mjs ./
COPY client ./client
RUN npm ci && npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    SQLITE_JOURNAL_MODE=DELETE

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY server.js data-store.js company-config.js format-utils.js order-notify.js ai-prompt.js pdf-catalog.js pdf-core.js pdf-order.js docker-entrypoint.js ./
COPY ai-core ./ai-core
COPY ai-functions ./ai-functions
COPY config ./config
COPY server ./server
COPY client/public ./client/public

RUN mkdir -p /app/data /app/uploads \
    && chown -R node:node /app

USER node

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "docker-entrypoint.js"]
