# Instalar con el mismo lockfile que usa el proyecto, sin añadir Bun al servidor.
FROM oven/bun:1.4.4-alpine AS packages
WORKDIR /app
COPY package.json bun.lock ./

FROM packages AS dependencies
RUN bun install --frozen-lockfile --ignore-scripts --network-concurrency=12

FROM packages AS production
COPY --from=dependencies /root/.bun/install/cache /root/.bun/install/cache
RUN bun install --production --frozen-lockfile --ignore-scripts --offline

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Mantener el servidor fuera de los archivos públicos de la etapa builder.
FROM builder AS server
RUN ./node_modules/.bin/esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/server.mjs
RUN ./node_modules/.bin/esbuild scripts/copiar-a-s3.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/copiar-a-s3.mjs

FROM node:22-alpine AS runner
WORKDIR /app
RUN mkdir -p .data && chown node:node .data
ENV NODE_ENV=production
ENV PORT=3000
ENV PERSISTENCE_DIR=/var/lib/ayudaecuador/data

COPY --from=production /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
COPY --from=server /app/dist/server.mjs ./server.mjs
COPY --from=server /app/dist/copiar-a-s3.mjs ./copiar-a-s3.mjs
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/portable/cpanel-python ./portable/cpanel-python
COPY --from=builder /app/portable/cpanel-laravel ./portable/cpanel-laravel
COPY --from=builder /app/docs ./docs
COPY --from=builder /app/public ./public
COPY --from=builder /app/LICENSE ./LICENSE

# Pedidos de ayuda y fotos privadas: montar un volumen aquí para no perderlos
ENV UPLOADS_DIR=/app/data/uploads
RUN mkdir -p /app/data/uploads && chown -R node:node /app/data

# Donaciones, reportes y muro: montar otro volumen aquí, o cada despliegue los borra
RUN mkdir -p /var/lib/ayudaecuador/data && chown -R node:node /var/lib/ayudaecuador

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/v1/health" >/dev/null && wget -qO- "http://127.0.0.1:${PORT}/" >/dev/null || exit 1

CMD ["node", "server.mjs"]
