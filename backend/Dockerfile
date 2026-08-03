# syntax=docker/dockerfile:1.9
# Build context is the REPO ROOT — @lms/backend imports the @lms/shared workspace.
ARG BUN_VERSION=1.3

FROM oven/bun:${BUN_VERSION}-alpine AS build
WORKDIR /src
# Manifests first, so `bun install` caches independently of source edits.
COPY package.json bun.lock ./
COPY backend/package.json  backend/
COPY frontend/package.json frontend/
COPY shared/package.json   shared/
COPY ai/package.json       ai/
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile
COPY shared/  shared/
COPY backend/ backend/
# The repo's own script, so local and CI builds cannot drift apart.
RUN bun run build:backend

FROM oven/bun:${BUN_VERSION}-alpine
# Bun has no Lambda runtime interface client. The Lambda Web Adapter is one:
# it registers as an external extension, ships its own RIC, and translates each
# Lambda invocation into a plain HTTP request against $PORT. The binary is
# statically linked, so it runs on this musl/Alpine base unchanged.
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0 /lambda-adapter /opt/extensions/lambda-adapter
# LWA listens for the app on AWS_LWA_PORT (default 8080) and falls back to PORT;
# Bun's default-export server reads PORT. Setting PORT satisfies both.
ENV NODE_ENV=production PORT=8080
WORKDIR /var/task
COPY --from=build /src/backend/dist/index.js .
# src/index.ts ends in `export default app`, and Bun serves any default export
# exposing fetch() — so this runs the Hono app as an HTTP server. The
# `export const handler` in that file is unused under this runtime.
CMD ["bun", "run", "index.js"]
