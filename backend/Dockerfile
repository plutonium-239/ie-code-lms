# syntax=docker/dockerfile:1.9
# Build context is the REPO ROOT — @lms/backend imports the @lms/shared workspace.
ARG BUN_VERSION=1.3
ARG NODE_VERSION=22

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
# Whole app -> one minified ESM file; .mjs is how Lambda knows to load it as a module.
# --external pg-native: pg's optional native binding is never loaded at runtime, but
# the bundler still resolves the require() and fails without this.
RUN bun build backend/src/index.ts --target=node --format=esm --minify \
      --external pg-native --outfile=/out/index.mjs

FROM public.ecr.aws/lambda/nodejs:${NODE_VERSION}
ENV NODE_ENV=production
# Nothing at runtime uses npm/npx/corepack, but they drag their own CVEs into the Trivy gate.
RUN rm -rf /var/lang/lib/node_modules/npm /var/lang/lib/node_modules/corepack \
           /var/lang/bin/npm /var/lang/bin/npx /var/lang/bin/corepack
# No node_modules, no source, no package manager — the base image plus one file.
COPY --from=build /out/index.mjs ${LAMBDA_TASK_ROOT}/
CMD ["index.handler"]
