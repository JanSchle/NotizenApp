# Aufgaben: Container für den Betrieb hinter einem Reverse Proxy mit TLS (nginx, Caddy, Traefik …).
# Node 26 bringt eingebautes SQLite und führt TypeScript direkt aus; der Server hat keine npm-Laufzeitabhängigkeiten.

FROM node:26-alpine AS bau
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm test

FROM node:26-alpine
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4310 \
    DATA_DIR=/data \
    TRUST_PROXY=1 \
    MASTER_KEY_FILE=/run/secrets/master_key \
    TZ=Europe/Berlin
WORKDIR /app
COPY --from=bau /app/package.json ./
COPY --from=bau /app/server ./server
COPY --from=bau /app/shared ./shared
COPY --from=bau /app/scripts ./scripts
COPY --from=bau /app/scan ./scan
COPY --from=bau /app/docs ./docs
COPY --from=bau /app/mcp ./mcp
COPY --from=bau /app/paket ./paket
COPY --from=bau /app/README.md /app/KONZEPT.md ./
COPY --from=bau /app/web/dist ./web/dist
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 4310
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4310/healthz || exit 1
CMD ["node", "server/index.ts"]
