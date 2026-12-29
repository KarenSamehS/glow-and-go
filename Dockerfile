# The live site: one server for the API and the site. For work on your own
# computer, use docker-compose.yml.

FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:24-alpine AS api
WORKDIR /api
# Installing also runs "prisma generate", which needs the schema.
COPY api/package.json api/package-lock.json api/prisma.config.ts ./
COPY api/prisma/ prisma/
RUN npm ci
COPY api/ ./
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production WEB_FOLDER=/app/web
COPY --from=api /api/package.json /api/prisma.config.ts ./
COPY --from=api /api/node_modules/ node_modules/
COPY --from=api /api/prisma/ prisma/
COPY --from=api /api/dist/ dist/
COPY --from=web /web/dist/ web/
# The help assistant answers from the guide. The API looks for it at ../docs.
COPY docs/guide.md /docs/guide.md
# Nothing in the app needs to change its own files.
USER node
# Brings the database up to date, then starts the server. See api/src/live.ts.
CMD ["node", "dist/live"]
