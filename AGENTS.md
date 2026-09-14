# AGENTS.md — Working in the LMS Monorepo

> This file documents the non-obvious patterns, commands, and architecture decisions an agent needs to know to work effectively in this codebase.

## Project Overview

A **flat Bun monorepo** for a Learning Management System. Four workspace packages (`backend`, `frontend`, `shared`, `ai`) managed by Bun workspaces. This is a PostgreSQL/Hono/AWS Lambda tech stack.

- **Runtime / package manager**: Bun (not Node/npm)
- **Backend**: Hono + `@hono/zod-openapi` + Drizzle ORM + PostgreSQL
- **Frontend**: Svelte + Vite; typed API client generated from `shared/spec` via a Vite plugin
- **Lint / Format**: `oxlint` + `oxfmt` (OxC toolchain)
- **Deploy target**: AWS Lambda (backend bundled to a single JS file via `bun build`)

## Repository Layout

```
.
├── backend/
│   ├── src/
│   │   ├── index.ts              # Hono app entry; mounts routers, applies auth, exports Lambda handler
│   │   ├── modules/              # Business logic routers (one per domain)
│   │   ├── db/
│   │   │   ├── client.ts         # Drizzle + pg Client + optional Valkey cache
│   │   │   ├── valkey-cache.ts   # Custom Drizzle Cache backed by Redis (ioredis)
│   │   │   └── schema/           # Drizzle table definitions (see below for file split)
│   │   ├── config/
│   │   │   ├── env.ts            # Zod-validated env schema
│   │   │   ├── drizzle.config.ts # Drizzle Kit config (outputs to root drizzle/)
│   │   │   └── scalar.config.ts  # Scalar API docs config
│   │   ├── middlewares/
│   │   │   └── auth.ts           # requireAuth — JWT verification, sets userId in context
│   │   └── utils/
│   │       ├── route-typing.ts   # SafeOpenAPIHono / SafeRouteHandler
│   │       ├── ai.ts             # Calls external AI_SERVICE_URL (auto-tag, generate questions)
│   │       └── email.ts          # nodemailer (gmail) for registration + password reset emails
│   ├── openapi.json              # (generated/exported)
│   └── package.json
├── shared/
│   ├── spec/                     # OpenAPI route specs (Zod schemas + createRoute) — the API contract
│   ├── api-client-plugin/        # Vite plugin that generates the frontend's typed API client from specs
│   ├── db-defn/                  # SQL migrations + effective-schema.psql (canonical DDL)
│   ├── enums.ts                  # Const arrays of enum values — SINGLE SOURCE shared by DB + specs
│   └── registration-email.template.html
├── frontend/
│   └── src/
│       └── api/                  # Generated typed client (api-client.ts) + fetch wrapper (call.ts)
├── docs/
│   ├── routes/                   # Per-route implementation docs (follow template in docs/README.md)
│   └── flows/                    # Cross-cutting flow docs (quiz-scoring, user-lifecycle, outline)
├── drizzle/                      # Auto-generated Drizzle introspection output (gitignored)
└── swagger-manual.json           # Legacy Swagger spec from old system
```

## Essential Commands

Run everything from the **repo root** unless noted.

| Command                  | Purpose                                                     |
|:-------------------------|:------------------------------------------------------------|
| `bun install`            | Install deps (deduplicates across workspaces automatically) |
| `bun run dev`            | Run both backend + frontend in parallel                     |
| `bun run dev:backend`    | Backend hot-reload (`bun --watch --hot`)                    |
| `bun run dev:frontend`   | Frontend dev server                                         |
| `bun run build:backend`  | bun build+bundle → `backend/dist/index.js` (Lambda-ready)   |
| `bun run build:frontend` | Frontend production build                                   |
| `bun run check`          | Typecheck (`tsgo --noEmit`)                                 |
| `bun run lint`           | oxlint                                                      |
| `bun run lint:fix`       | oxlint with auto-fix                                        |
| `bun run fmt`            | oxfmt (4-space tabs, 120 print width)                       |
| `bun run fmt:check`      | oxfmt check (CI)                                            |
| `bun run quality`        | lint + fmt check                                            |
| `bun run new-migration`  | Migration helper: Create a new templated migration script   |

**Backend-only (inside `backend/` or with `bun run --cwd backend`):**
- `bun run build:bun` — bundle for Bun target (`dist/index.js`)
- `bun run build:node` — bundle for Node target (`dist/index-node.js`)
- Drizzle Kit commands: `bunx drizzle-kit` inside `backend/` (uses `config/drizzle.config.ts`, outputs to root `drizzle/`)

## Architecture & Data Flow

### 1. OpenAPI-First Contract (`shared/spec/*.spec.ts`)

The API surface is **defined in the shared package and documentation first**, then implemented in the backend and consumed by the frontend. Each spec file exports `createRoute()` configs containing:
- HTTP method and path (paths have **no prefix** — the mount prefix is provided by the `*Specs` export, see below)
- Zod schemas for params, query, body
- Zod schemas for every documented response status code

Each spec file also exports a `*Specs` object that pairs the mount prefix with the list of route specs:
```ts
export const authSpecs = {
    prefix: "/auth",
    routes: [registerSpec, loginSpec, forgotPasswordSpec, resetPasswordSpec],
} as const satisfies SpecGroup;
```

The backend's `index.ts` uses `*Specs.prefix` for mounting (no hardcoded prefixes — no drift). The frontend's Vite plugin uses `*Specs` to generate the typed client (see section 8 below).

See `shared/spec/README.md` for the full spec authoring rules. Key points:
- Generic schemas go in `common.ts` (e.g. `ErrorSchema = z.object({ message: z.string() })`).
- API tags are defined in `shared/spec/api_tags.ts` and referenced via `tags: [APITags.X.name]`.
- Use `// # <route>` comments to separate sections.
- Don't use deprecated Zod types — `z.email()` not `z.string().email()`.
- Register named models for the OpenAPI doc with `.openapi("name")` on Zod object schemas (e.g. `UserSchema.openapi("user")`).
- **Do not create an `index.ts` that re-exports specs** — import directly from the source file (e.g. `from "@lms/shared/spec/auth.spec"`).
- Always keep route documentation up to date in `docs/routes/<route>.md`. The format and more instructions are defined in the docs READMEs.

### 2. Documentation (`docs/`)

`docs/` is the **ground truth** for how the system behaves. Specs and handlers implement the docs, not the other way around. When implementing a new module, read `docs/routes/<module>.md` first for the exact method, path, query params, body shape, and response contract. A behavior change ships with its doc update in the same PR.

The folder has three doc types with distinct purposes:

- **`docs/routes/`** — one file per spec file. Each route is a `## <route>` block following the template in `docs/README.md`.
- **`docs/flows/`** — cross-cutting behavior spanning multiple routes/modules: e.g. `quiz-scoring.md` (objective quiz scoring algorithm), `content-access.md` (CloudFront signed cookies for RBAC). A cross-cutting feature needs a flow doc when existing ones have analogues.
- **`docs/pages/`** — documents **what information appears on each screen and why**, deliberately saying nothing about layout, ordering, or interaction patterns. Organized by audience: `entry-and-universal/`, `trainee/`, `trainer-admin/`.

The shared concepts in `docs/pages/README.md` are **domain rules that constrain code across the whole app**.

`docs/DEPLOYMENT.md` covers the deploy pipeline, and there is no branch protection by design (the `prod` environment's required reviewers is the only gate). Env var changes must update this file alongside `env.ts`. The frontend envs (build time substitution) are defined in `vite.config.ts`.

Markdown is not formatted by oxfmt (`.oxfmtrc.json` ignores `*.md`); don't run formatters on docs.

### 3. Backend Modules (`backend/src/modules/*.ts`)

Each domain has a router module. **Crucially**, you must use the custom classes from `route-typing.ts`:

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

**Do not bypass `safeOpenapi()`** — the regular `openapi()` method does not enforce response contracts. (The root app in `index.ts` uses plain `OpenAPIHono` because it only chains routers; that's fine.)

### 4. Routing & Auth (`index.ts`)

Route groups are mounted in `index.ts`. Mount prefixes come from the `*Specs` exports (no hardcoded paths). Auth is applied **per group** with `app.use(`${prefix}/*`, requireAuth)` **before** `app.route(prefix, ...)`:

```ts
app.route(authSpecs.prefix, authAPI);                          // auth group: NOT globally gated
app.use(`${processSpecs.prefix}/*`, requireAuth);
app.route(processSpecs.prefix, processAPI);
// ...same pattern for content, course, question, generated-session, tag, task, user
```

The `/auth` group is special — it is **not** behind a global `requireAuth`. Individual endpoints inside `auth.ts` opt into auth as needed (e.g. `authAPI.use("/register", requireAuth)` makes register admin-only, while login/forgot-password/reset-password remain public).

The `requireAuth` middleware (`middlewares/auth.ts`) verifies a Bearer JWT (signed with `jose`, HS256) and sets:
- `c.get("userId")` — the user's UUID (`sub` claim)

To check a user's per-process role (e.g. for a 403 gate), query the `user_processes` join table or check `users.permissions` for the global `"All"` permission — see `isTrainerOrAdmin` in `backend/src/utils/general.ts`. Roles are **per-process**, not global.

OpenAPI docs (Scalar) are served at `/docs` and `/openapi.json` **only when `NODE_ENV === "development"`**.

### 5. Database Layer (`backend/src/db/schema/`)

- **ORM**: Drizzle ORM (`node-postgres` driver) with `pg-core`
- **Schema files are split by dependency layer** (important — imports must respect this ordering):
  - `enums.ts` — `pgEnum()` definitions. Enum **values** are imported from `shared/enums.ts` (const arrays) so the same values are reused in Zod specs. Enum **names** are snake_case with `_enum` suffix (e.g. `user_role_enum`).
  - `users_processes.ts` — `users`, `processes`, `batches` (no other table deps)
  - `content_questions.ts` — `tags`, `contents`, `questions`, `questionOptions`, `generatedContentTags`, `generatedQuestionSessions` (depend on users + processes)
  - `tasks_assignments_courses.ts` — `tasks`, `courses`, `courseModules`, `courseItems`, `courseEnrollments`, `enrollmentItemProgress`, `assignments`, `assignmentResponses` (depend on all prior tables)
  - `jointables.ts` — join/association tables: `userProcesses`, `contentTags`, `questionTags`, `questionContentReferences`, `courseTags`, `taskQuestions`
- **Column naming**: camelCase in TS, snake_case DB names via string args (e.g. `varchar("mobile_number", { length: 20 })`).
- **Audit columns**: editable entities get `createdBy`, `updatedBy`, `createdAt`, `updatedAt` (all snake_case in DB). `created_at`/`updated_at` default to `CURRENT_TIMESTAMP`; `updated_at` is auto-maintained by the `update_modified_column()` trigger defined in SQL.
- **References**: immutable references = arrays of UUIDs; mutable references = join tables.
- **Auto-generated schema**: root `drizzle/` (`schema.ts`, `relations.ts`) is generated by Drizzle Kit introspection — **do not hand-edit**. Schema source of truth is `backend/src/db/schema/`.
- **Raw SQL reference**: `shared/db-defn/effective-schema.psql` is the canonical PostgreSQL DDL (schema + all migrations folded together). New migrations go in `shared/db-defn/migration-YYYY-MM-DD.psql`. Use the `new-migration` package script to create one.
- **Never modify Drizzle schema files to satisfy type checks or specs.** The Drizzle schema must always reflect the actual database. If a column constraint or type needs to change, create a new migration SQL file in `shared/db-defn/` first (using the helper), ask the user to run it (do not run yourself), then update the Drizzle schema to match. Never deviate the schema from the database.

### 6. Caching (`backend/src/db/valkey-cache.ts`)

An optional **Valkey/Redis** cache layer plugs into Drizzle's cache API. It is enabled only when `VALKEY_URL` is set in env. The Valkey endpoint is shared with another application, so this app isolates its keyspace on a separate logical database (`VALKEY_LOGICAL_DB`, default `1`) via `SELECT` — the other app uses db 0. This requires a non-cluster Valkey instance (cluster mode rejects `SELECT`). When enabled with `{ global: true }`, it caches query results automatically (`strategy: "all"`) with a default TTL of 60s. Cache is invalidated on mutations via `onMutate({ tables })` — any cached key touching a mutated table is deleted. To use the cache explicitly on a query, pass Drizzle's cache options; otherwise the global strategy handles it.
> [!NOTE]: Our particular ElastiCache Serverless instance does support `SELECT`, so logical-DB isolation works.

### 7. External Services

- **AI service** (`utils/ai.ts`): calls `AI_SERVICE_URL` for two features:
  - `autoTagContent` / `autoTagContentAsync` — fire-and-forget tagging of newly created content that has an `s3Key`. Called from the content create handler.
  - `generateQuestions` — used by the generated-session module to create AI question sets.
- **Email** (`utils/email.ts`): nodemailer over gmail. `sendRegistrationMail` uses the HTML template in `shared/registration-email.template.html` (imported as a raw string via `shared/html.d.ts`). Email failures are caught and logged — they never fail the request.

### 8. Backend Environment Variables (`backend/src/config/env.ts`)

Zod-validated; the app **exits with code 1** on startup if any required env var is missing/invalid. `backend/.env` is gitignored. Required vars:

- `DATABASE_URL`, `CLOUDFRONT_BASE_URL`, `AI_SERVICE_URL` (URLs)
- `JWT_SECRET_KEY` (string), `JWT_EXPIRY` (default `7d`)
- `SMTP_EMAIL_USER`, `SMTP_EMAIL_PASSWORD`, `SMTP_HOST` (default gmail), `SMTP_PORT` (default 587)
- `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_S3_BUCKET_NAME`
- `AWS_CF_KEY_PAIR_ID`, `AWS_CF_PRIVATE_KEY` (base64-encoded; CloudFront signed cookies/URLs for content RBAC)
- `CORS_ORIGINS` (comma-separated list of allowed origins)
- **`VALKEY_URL`** (optional — enables caching), **`VALKEY_LOGICAL_DB`** (default `1` — logical database on a shared non-cluster Valkey; another app uses db 0)
- `NODE_ENV` (`development` | `production` | `test`), `PORT` (default 3000 in dev; Dockerfile overrides to 8080 for Lambda Web Adapter)

### 9. Frontend Typed API Client (`shared/api-client-plugin`)

The frontend gets a fully typed API client **without importing anything from the backend**. The types come from the same Zod schemas in `shared/spec` that the backend uses for validation.

**How it works:**
1. A Vite plugin (`shared/api-client-plugin/index.ts`) scans `shared/spec/` for `*.spec.ts` files
2. It loads each file's `*Specs` export (prefix + routes) via Vite's SSR module loader (`server.ssrLoadModule`)
3. For each route, it generates a typed function with:
   - Input types from `z.input` on the spec's request schemas (params, body, query)
   - Response types from `z.infer` on each documented status code's schema
   - Literal status codes (e.g. `200 | 404 | 422`) preserved as a discriminated union
4. The generated file (`frontend/src/api/api-client.ts`) is gitignored — regenerated on dev server start and on spec file changes

**Call shape:**
```ts
client.content.create.$post({ json: { ... } })        // named route → object with $method
client.content.$get({ param: { content_id: id } })    // param-only route → bare function
client.auth.login.$post({ json: { empId, password } })
client.process.batchCreate.$post({ param: { process_id }, json: { ... } })
```

- Param-only routes (e.g. `GET /{content_id}`) flatten to `$method` directly on the group object
- Named routes (e.g. `POST /create`) are objects with `$method` properties
- The runtime fetch wrapper (`frontend/src/api/call.ts`) handles URL param substitution, query string building, and JSON serialization

**Why not Hono RPC?** Hono RPC requires the frontend to import `typeof app` from the backend, creating a type-level dependency from frontend → backend. This breaks the architecture's principle that the frontend depends only on `shared`. The codegen approach uses only `shared/spec` types.

**Why not OpenAPI codegen (hey-api, openapi-fetch, etc.)?** Those generate types from `openapi.json`, creating a second representation of the contract. The codegen approach uses the actual Zod schemas from `shared/spec` directly — one source of truth.

See `shared/api-client-plugin/README.md` for implementation details.

### 10. Frontend Guidelines
- Do not use `<div>`s or `<button>`s with an `onClick` for navigation. Use `<a>` with `href` in all possible cases. If that is not feasible, use `<button>`s and not `<div>`s. This is Svelte not JSX.
- Prefer to never use `$effect`s - `$derived` can do almost everything. Using/over-using `$effect` is usually a sign the frontend architecture is not well planned. Once again, this is Svelte not JSX.
- **Never redefine API response types locally.** Always derive them from the shared Zod schemas: `import type { XSchema } from "@lms/shared/spec/..."` + `import type { z } from "zod"` + `type X = z.infer<typeof XSchema>`. If a response schema isn't exported from its spec, export it.
- **sv-router file-based routing**: a leaf file `foo.svelte` (route `/foo`) and a directory `foo/[id].svelte` (route `/foo/:id`) **cannot coexist** — the leaf file claims the `/foo` key and hides the directory. Use `foo/index.svelte` for the list + `foo/[id].svelte` for the detail.
- **sv-router hooks** (`hooks.ts` at a route level): must `export default { beforeLoad, afterLoad, ... } satisfies Hooks` — a **default export**, not named exports.
- **sv-router hook ordering**: ancestor `beforeLoad` runs before nested `beforeLoad` (root bootstraps auth before any nested hook). `afterLoad` hooks fire with `void` (not awaited sequentially) — nested `afterLoad` can't rely on ancestor `afterLoad` completing.
- **`navigate()` with params**: use `navigate("/route/:param", { params: { param } })` — the literal template + params object. Do NOT wrap with `navigate(p(...))`; `navigate` needs the literal path for its type signature.
- **Root route guard**: the root `beforeLoad` guard (in `src/routes/hooks.ts`) redirects any unauthenticated-scoped path to `/processes`. When adding a new top-level route namespace, update `isProcessRoute` to match it, or every route in that namespace bounces to `/processes`.
- **Svelte file documentation comments**: Comment intent (not implementation) inside `<script>` blocks and the markup. Apply these rules:
    - **Group related declarations under one comment** rather than annotating each. Use a single header like `// Form input fields` above a run of simple states, not a per-line comment.
    - **Comment only what isn't obvious from the code.** Skip per-state restatements of the variable's type or name. Do comment error/action flags (`formErrors`, `formSubmitting`), non-trivial `$derived`s, `$effect`s, and any function doing multi-step logic (data fetching, mutations, lifecycle hydration). The comment should explain *why*, not restate *what*.
    - **One line per comment — no hard wrapping.** Svelte files are soft-wrapped in editors; let the comment sit on a single line regardless of length. The only exception is a genuine multi-sentence function docstring where line breaks carry meaning.
    - **Drop unhelpful implementation restatements** like "converted to number on submit" or "null means no replacement was picked". The code already says that.
    - **In-HTML comments** use the format `<!-- : <comment> -->` (note the colon-space after `<!--`). Use them sparingly — only as visual anchors for large element groups whose role is easy to lose context of (e.g. `<!-- : Form actions: cancel + submit -->` above a row of phase-driven buttons). Do **not** annotate small/individual components like a Button, TextInput, or a single form field; the label text is self-documenting.
- **Typecheck/Linting/Formatting order**: `bun run fmt` followed by `bun run check` followed by `bun run lint`. Do not try to run these any of the source tools through bunx/npx.

## Conventions & Style

- **Formatter**: `oxfmt` — 4-space tabs, 120 print width, `arrowParens: avoid`, `sortImports: true`. Config in `.oxfmtrc.json` (JSON files use 2-space, 80 width).
- **Imports**:
  - Use `type` imports where possible (shared `tsconfig.json` has `verbatimModuleSyntax: true`).
  - **Backend uses `.ts` extensions in relative imports** (e.g. `import env from "../config/env.ts"`). Shared specs do **not** use extensions (imported via the `@lms/shared/spec/*` path alias).
  - Import directly from source files — **no barrel `index.ts` re-exports** (explicitly avoided; see `backend/README.md` and `shared/spec/README.md`).
  - Import Drizzle table objects from their schema file directly (e.g. `import { users } from "../db/schema/users_processes.ts"`), respecting the dependency layering.
- **No `Bun.*` APIs**: don't depend on Bun-specific libraries — keep the runtime swappable (per `backend/README.md`).
- **IDs**: everything is **UUID** (`z.uuid()`). The old system used MongoDB ObjectIds; do not use them anywhere.
- **Field naming**: the API expects the new simplified SQL column names (camelCase) directly. No legacy field mapping in handlers (e.g. `name` not `userName`, `text` not `questionText`).
- **Paths**: backend `tsconfig.json` maps `"@lms/shared/*"` to `"../shared/*"`.
- **Date serialization**: Drizzle returns `Date` objects for timestamps; handlers convert to ISO strings via `.toISOString()` in a `map*` helper before returning. Specs use `z.iso.datetime()`.
- **Null vs undefined**: DB nullable columns yield `null`, but specs often expect `undefined` for optional fields. The `map*` helpers convert with `?? undefined`. When constructing inserts, pass `?? null` for optional FKs.
- **Section comments**: use `// # <route>` in spec files and `// # <Route>` in modules to separate endpoints.

## Handler Patterns

A typical handler follows this shape (see `modules/content.ts`, `modules/user.ts` for canonical examples):

```ts
const someHandler: SafeRouteHandler<typeof someSpec> = async c => {
    const { param_id } = c.req.valid("param");      // validated path params (snake_case as in spec)
    const body = c.req.valid("json");                // validated body
    const query = c.req.valid("query");              // validated query (use ?? defaults for page/limit)

    const [entity] = await db.select().from(table).where(eq(table.id, param_id)).limit(1);
    if (!entity) return c.json({ message: "X not found" }, 404);

    // ... business logic, mutations set createdBy/updatedBy from c.get("userId") ...

    return c.json(mapEntity(updated), 200);          // map DB row → spec-shaped response
};
```

- **Validation is automatic** — `c.req.valid("json"|"param"|"query")` returns Zod-parsed data. Do not manually validate or send 422s (the OpenAPI middleware handles 422 for invalid input).
- **Existence checks** return `{ message }` with the appropriate 4xx status (404 for not-found, 409 for duplicates).
- **`createdBy`/`updatedBy`** are always set from `c.get("userId")` on inserts/updates.
- **Empty-body responses** (201/204 with no body): use `c.body(null, 201)` or `c.body(null, 204)` — **never** `c.json()` for these statuses (the safe wrapper will reject it).

## Testing

There is **no automated test suite**. The project relies on:
- `bun run check` (tsgo typecheck) + `bun run lint` (oxlint) for static analysis
- `SafeOpenAPIHono` runtime response validation as a form of contract testing
- Manual testing via the dev server

If you add tests, follow the Bun test runner convention (`bun test`).

## Key Gotchas

1. **Empty body responses**: for 201/204 with no body, use `c.body(null, 201)` / `c.body(null, 204)`. Calling `c.json()` for a status with no JSON schema in the spec triggers a contract-breach 500.
2. **No multipart file uploads in routes.** - files go direct to S3 via pre-signed URLs (route TBD); all routes accept `application/json`. Do not add `multipart/form-data` routes.
3. **`/auth` is not globally auth-gated** — login, forgot-password, and reset-password are public. Only `/register` within the auth group requires auth (admin). All other route groups are gated by `requireAuth` in `index.ts`.
4. **`drizzle/` at root** is gitignored auto-generated introspection output. Drizzle Kit config (`backend/src/config/drizzle.config.ts`) outputs there. Schema source of truth is `backend/src/db/schema/`.
5. **AWS Lambda cold starts**: the backend build tree-shakes and bundles everything into a single `dist/index.js` to minimize cold start time.
6. **Enum values are defined once** in `shared/enums.ts` and consumed by both the DB schema (`pgEnum`) and the Zod specs (`z.enum(...)`). Change them in one place.
7. **Docs follow a template**: `docs/routes/*.md` per-route docs use the format in `docs/README.md` (Purpose / What it does / Request schema table / DB objects touched / Data transformations / Response contract). `docs/flows/*.md` documents cross-cutting flows.
8. **`docs/` is the ground truth** for the route shapes and how they behave. When implementing a new domain, read the corresponding `docs/routes/<domain>.md` first for the exact method, path, query params, body shape, and response contract. (`shared/migrating-routes.md` is outdated — do not reference it.)
9. **The generated API client** (`frontend/src/api/api-client.ts`) is gitignored and regenerated by the Vite plugin on dev server start. Do not commit it. Do not edit it manually. If types seem stale, restart the dev server or touch any `*.spec.ts` file.
10. **The `*Specs` prefix must match** the backend's mount in `index.ts`. Since `index.ts` reads the prefix from `*Specs`, they cannot drift — but if you add a new spec file, you must add its `*Specs` export and wire it in both `index.ts` and (if applicable) the frontend.
11. **Route name derivation** in the plugin builds a nested object tree from non-param path segments, camelCasing each segment (e.g. `/enrollments/user/{process_id}/{user_id}` → `client.<group>.enrollments.user.$get`). Segments that share a prefix become nested objects: `/enrollments/user/...` and `/enrollments/process/...` produce `enrollments: { user: {...}, process: {...} }`. If two routes in the same group collide on the same final key, the last one wins silently — keep route paths distinct.
