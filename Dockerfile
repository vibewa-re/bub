# This runs on the machine's own processor, also when the image is for another. better-sqlite3
# comes with a build for each, and DuckDB's is installed for the right one at the end.
FROM --platform=$BUILDPLATFORM node:26-slim AS build
ARG TARGETARCH
WORKDIR /app
COPY .npmrc package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
# The build only checks that these are set. The real values are read when bub starts.
RUN DATABASE_URL=:memory: ORIGIN=http://localhost \
	BETTER_AUTH_SECRET=only-used-while-building-the-image npm run build
# Fails here, and not when bub starts, if DuckDB has no build for the processor.
RUN case "$TARGETARCH" in amd64) cpu=x64 ;; arm64) cpu=arm64 ;; \
	*) echo "bub has no image for the processor '$TARGETARCH'." >&2; exit 1 ;; esac \
	&& npm ci --omit=dev --ignore-scripts --os=linux --libc=glibc --cpu=$cpu \
	&& rm -rf node_modules/@duckdb/node-bindings-*-musl \
	&& test -f node_modules/@duckdb/node-bindings-linux-$cpu/package.json && mkdir /data

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATABASE_URL=/data/bub.db
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY drizzle ./drizzle
COPY src/commands/*.ts ./
COPY --from=build --chown=node:node /data /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --start-period=30s --start-interval=1s \
	CMD ["node", "-e", "fetch('http://127.0.0.1:3000/.well-known/bub').catch(() => process.exit(1))"]
CMD ["node", "build"]
