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
RUN bun run --cwd backend build:bun

FROM oven/bun:${BUN_VERSION}-alpine
# The bun image is rebuilt on Bun's release cadence, not Alpine's security

# Bump this date to force a fresh `apk upgrade` (picks up new Alpine security patches).
# This is to solve trivy finding new vulns in package versions that are already in docker's build cache (would not be updated otherwise).
ARG APK_REFRESH=2026-09-01
RUN apk upgrade --no-cache
# Bun has no Lambda runtime interface client. The Lambda Web Adapter is one:
# it registers as an external extension, ships its own RIC, and translates each
# Lambda invocation into a plain HTTP request against $PORT. The binary is
# statically linked, so it runs on this musl/Alpine base unchanged.
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0 /lambda-adapter /opt/extensions/lambda-adapter
# PORT: LWA looks for the app on AWS_LWA_PORT (default 8080), falling back to
# PORT; Bun's default-export server reads PORT. Setting PORT satisfies both.
#
# NODE_ENV: set per Lambda function, not here — a function's environment
# variables override an image's ENV, so the dev function can carry
# NODE_ENV=development while both environments run the identical image. This
# `production` value is only the fail-safe default: NODE_ENV gates /docs and
# /openapi.json in src/index.ts, and the Zod schema defaults to "development",
# so an unset variable would publish the API docs. Defaulting to production
# means forgetting to set it hides docs rather than exposing them.
ENV NODE_ENV=production PORT=8080
WORKDIR /var/task
COPY --from=build /src/backend/dist/index.js .

ARG SENTRY_RELEASE=""
ENV SENTRY_RELEASE=$SENTRY_RELEASE
# src/index.ts ends in `export default app`, and Bun serves any default export
# exposing fetch() — so this runs the Hono app as an HTTP server. The
# `export const handler` in that file is unused under this runtime.
CMD ["bun", "run", "index.js"]
