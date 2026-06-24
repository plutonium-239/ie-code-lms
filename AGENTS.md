# AGENTS.md — Working in the LMS Monorepo

> This file documents the non-obvious patterns, commands, and architecture decisions an agent needs to know to work effectively in this codebase.

## Project Overview

A **flat Bun monorepo** for a Learning Management System. Three workspace packages (`backend`, `frontend`, `shared`) managed by Bun workspaces. This is a **rewrite from a legacy MongoDB/Node stack** to PostgreSQL/Hono/AWS Lambda.

- **Runtime / package manager**: Bun (not Node/npm)
- **Backend**: Hono + `@hono/zod-openapi` + Drizzle ORM + PostgreSQL
- **Frontend**: Vite (currently skeleton; heavy work is backend)
- **Lint / Format**: `oxlint` + `oxfmt` (OxC toolchain)
- **Deploy target**: AWS Lambda (backend bundled to a single JS file via `bun build`)

## Repository Layout

```
.
├── backend/
│   ├── src/
│   │   ├── index.ts              # Hono app entry; exports Lambda handler
│   │   ├── modules/              # Business logic routers (one per domain)
│   │   ├── db/
│   │   │   └── schema/           # Drizzle table definitions (enums, users, jointables)
│   │   ├── config/
│   │   │   ├── env.ts            # Zod-validated env schema
│   │   │   └── drizzle.config.ts # Drizzle Kit config
│   │   ├── middlewares/          # (currently empty)
│   │   └── utils/
│   │       └── route-typing.ts   # SafeOpenAPIHono / SafeRouteHandler
├── shared/
│   ├── spec/                     # OpenAPI route specs (Zod schemas + createRoute)
│   ├── migrating-routes.md       # Canonical mapping of frontend API calls → backend routes
│   ├── db-defn/                  # (empty placeholder)
│   └── index.ts
├── frontend/
│   └── index.ts                  # Skeleton
├── drizzle/                      # Auto-generated Drizzle introspection output
├── docs/
│   ├── routes/                   # (empty)
│   └── flows/                    # (empty)
└── swagger-manual.json           # Legacy Swagger spec from old system
```

## Essential Commands

Run everything from the **repo root** unless noted.

| Command                  | Purpose                                                     |
|:-------------------------|:------------------------------------------------------------|
| `bun install`            | Install deps (deduplicates across workspaces automatically) |
| `bun run dev`            | Run **both** backend + frontend in parallel                 |
| `bun run dev:backend`    | Backend hot-reload (`bun --watch --hot`)                    |
| `bun run dev:frontend`   | Frontend dev server                                         |
| `bun run build:backend`  | bun build+bundle → `backend/dist/index.js` (Lambda-ready)   |
| `bun run build:frontend` | Frontend production build                                   |
| `bun run lint`           | oxlint                                                      |
| `bun run lint:fix`       | oxlint with auto-fix                                        |
| `bun run fmt`            | oxfmt (4-space tabs, 120 print width)                       |
| `bun run fmt:check`      | oxfmt check (CI)                                            |
| `bun run quality`        | lint + fmt check                                            |

**Backend-only (inside `backend/`):**
- `bun run deploy` — build + zip + update AWS Lambda function (requires AWS creds)
- `bun run zip` — create `lambda.zip` from `dist/index.js`
- Drizzle Kit commands are available via `npx drizzle-kit` or `bunx drizzle-kit` inside `backend/`

## Architecture & Data Flow

### 1. OpenAPI-First Contract (`shared/spec/*.spec.ts`)

The API surface is **defined in the shared package first**, then implemented in the backend. Each spec file exports a `createRoute()` configuration containing:
- HTTP method and path
- Zod schemas for params, query, body
- Zod schemas for every documented response status code

Example specs: `auth.spec.ts`, `process.spec.ts`, `task.spec.ts`, `content.spec.ts`, `user.spec.ts`, etc.

### 2. Backend Modules (`backend/src/modules/*.ts`)

Each domain has a router module (e.g., `auth.ts`). **Crucially**, you must use the custom classes from `route-typing.ts`:

- **`SafeOpenAPIHono`** instead of `OpenAPIHono`
- **`SafeRouteHandler<typeof SomeSpec>`** for handler typing

```ts
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing";
import { forgotPasswordSpec } from "@lms/shared/spec/auth.spec";

export const authAPI = new SafeOpenAPIHono();

const forgotPasswordHandler: SafeRouteHandler<typeof forgotPasswordSpec> = async (c) => {
    if (something) {
        return c.json({ message: "not right" }, 422);
    }
    return c.body(null, 204);
};

authAPI.safeOpenapi(forgotPasswordSpec, forgotPasswordHandler);
```

The `SafeOpenAPIHono` wrapper **intercepts `c.json()` at runtime** and:
1. Rejects undocumented HTTP status codes (returns 500 with an error log)
2. Validates the JSON payload against the Zod schema for that status code
3. Strips out fields not explicitly allowed by the Zod schema
4. Enforces that `c.json()` is not called for statuses that have no JSON body in the spec (e.g., 204)

**Do not bypass `safeOpenapi()`** — the regular `openapi()` method does not enforce response contracts.

### 3. Database Layer (`backend/src/db/schema/`)

- **ORM**: Drizzle ORM with `pg-core`
- **Enums**: `backend/src/db/schema/enums.ts` — use `pgEnum()` with snake_case names (e.g., `user_role_enum`)
- **Tables**: Split into logical files (`users.ts`, `jointables.ts`).
- **Column naming**: Use camelCase in TS, but specify snake_case DB names via string arguments (e.g., `varchar("mobile_number", { length: 20 })`).
- **Auto-generated schema**: `drizzle/schema.ts` and `drizzle/relations.ts` are generated by Drizzle Kit introspection — do not hand-edit them.
- **Raw SQL reference**: `shared/newSchema.psql` contains the canonical PostgreSQL DDL and conventions:
  - Every editable entity gets `created_by`, `updated_by`, `created_at`, `updated_at`
  - Immutable references = arrays of UUIDs
  - Mutable references = join tables
  - Add the `update_modified_column()` trigger for `updated_at` auto-update
- **Never modify Drizzle schema files to satisfy type checks or specs.** The Drizzle schema must always reflect the actual database. If a column constraint or type needs to change, write a migration SQL file in `shared/db-defn/` first, ask the user to run it (do not run yourself), then update the Drizzle schema to match. Never deviate the schema from the database.

### 4. Environment Variables (`backend/src/config/env.ts`)

Zod-validated. Required vars include `DATABASE_URL`, `JWT_SECRET_KEY`, `SMTP_EMAIL_USER`, `AWS_*` credentials, `CLOUDFRONT_BASE_URL`, `AI_SERVICE_URL`. The app exits with code 1 on startup if any required env var is missing or invalid.

## Conventions & Style

- **Formatter**: `oxfmt` with 4-space tabs, 120 print width, `arrowParens: avoid`, `sortImports: true`. Config in `.oxfmtrc.json`.
- **Imports**: Use `type` imports where possible (Bun/tsconfig has `verbatimModuleSyntax: true` in shared).
- **IDs**: Everything is **UUID** (`z.uuid()`). The old system used MongoDB ObjectIds; do not use them anywhere.
- **Field naming**: The API expects the new simplified SQL column names directly from the frontend. No legacy field mapping in route handlers (e.g., `name` not `userName`, `text` not `questionText`).
- **Paths**: Backend tsconfig maps `"@lms/shared/*"` to `"../shared/*"`.

## Testing

There is **no test suite currently configured**. The project relies on:
- `oxlint` for static analysis
- `SafeOpenAPIHono` runtime response validation as a form of contract testing
- Manual testing via the dev server

If you add tests, follow the Bun test runner convention (`bun test`).

## Key Gotchas

1. **Empty body responses**: For statuses like 201 or 204 with no body, do not call `c.json()`. Use `c.body(null, 201)` or `c.body(null, 204)`.
2. **No multipart file uploads in routes.** `shared/migrating-routes.md` is explicit: "No files will be sent to the backend. Instead, a new route will be defined later to allow pre-signed S3 urls to be generated... all routes accept `application/json`." Do not add `multipart/form-data` routes; files go direct to S3.
3. **Frontend is a skeleton** — `frontend/index.ts` and `shared/index.ts` are currently stubs.
4. **`drizzle/` at root** contains auto-generated introspection output. Schema source of truth is `backend/src/db/schema/`. Run `drizzle-kit generate` and `drizzle-kit migrate` from the backend directory.
5. **AWS Lambda cold starts**: The backend build tree-shakes and bundles everything into a single `dist/index.js` to minimize Lambda cold start time.
6. **`shared/migrating-routes.md`** is the authoritative guide for what routes the frontend expects. When implementing a new domain, read that file first to see the exact method, path, query params, and body shape.
