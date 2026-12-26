# Nothing here depends on the processor: better-sqlite3 comes with a build for each. So this runs
# on the machine's own one, also when the image is for another.
FROM --platform=$BUILDPLATFORM node:26-slim AS build
WORKDIR /app
COPY .npmrc package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
# The build only checks that these are set. The real values are read when bub starts.
RUN DATABASE_URL=:memory: ORIGIN=http://localhost \
	BETTER_AUTH_SECRET=only-used-while-building-the-image npm run build
RUN npm prune --omit=dev --ignore-scripts && mkdir /data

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
