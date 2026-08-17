# REVIEW.md — Reviewing PRs to the LMS Monorepo

> A reviewer's checklist of conventions, patterns, and gotchas **not already covered in `AGENTS.md`**. Read `AGENTS.md` first for architecture, layout, commands, and the OpenAPI-first contract; this file fills the gaps a reviewer needs to actually evaluate a change.

## How to use this file

Use the sections below as a checklist. Each item names the convention, where it lives, and what to flag in a PR. When a rule here conflicts with what you see in `AGENTS.md`, treat `AGENTS.md` as the source of truth unless evidenced from the code.

---

## 1. Wiring & Mounting (backend `index.ts`)

- **All routes are under the `/api` base path** — `new OpenAPIHono().basePath("/api")` (`backend/src/index.ts`). The frontend client hardcodes `/api` (`frontend/src/api/call.ts`) and CloudFront strips it before forwarding to Lambda. **Flag:** any new spec prefix that expects to be reachable without `/api`, or any frontend code that builds URLs without it.
- **Mounting is alphabetical** in `index.ts` (`analytics`, `assignment`, `process`, `content`, `course`, `question`, `generated-session`, `tag`, `asset`, `task`, `user`), with `/auth` first because it is not auth-gated. **Flag:** new groups inserted out of this order without a reason.
- **`app.use(`${prefix}/*`, requireAuth)` must precede `app.route(prefix, ...)`** for every gated group. **Flag:** a `route()` call appearing before its `use()` — the group becomes public.
- **No global error handler** — there is no `app.onError()` / `app.notFound()`. Handlers let DB errors propagate to Hono defaults. **Flag:** PRs that add a global `onError` without discussing the trade-off.
- **Global middleware** is only `logger()` and `cors()` (`index.ts:40-42`). CORS origin is a **function** checking `env.CORS_ORIGINS.split(",")`; `credentials: true` is set. **Flag:** static origin lists or missing `credentials: true`.
- **Two exports**: `handler` (Lambda adapter, `handle(app)`) and `default app` (used by the Docker runtime via `bun run index.js`). **Flag:** removing either one.

---

## 2. Documentation (`docs/`)

Beyond `AGENTS.md` §2:

### Doc-first workflow

- **A behavior change without a doc update is incomplete.** If a PR changes what a route does, what a flow steps through, or what info a screen shows, the matching doc must change in the same PR. **Flag:** code-only PRs that change observable behavior.
- **Spec/handler must match the doc.** The doc is the ground truth; the spec and handler are derived from it. **Flag:** a spec/handler PR whose behavior diverges from its doc, with no doc update.

### `docs/routes/` — route doc review checks

- **Template compliance.** Follow the template in `docs/README.md` exactly (section order, table format, what to omit — all specified there). **Flag:** extra headings, missing sections, or a table without the four columns.
- **No DB schema file paths** — refer to tables by name. **Flag:** `users_processes.ts` references in a route doc.
- **No full schema dumps** — the doc references the shape, it doesn't duplicate it. **Flag:** a route doc that pastes the full Zod schema.
- **No manual-validation/422 lines** — validation is automatic. The only 422s worth documenting are business-rule violations the handler sends. **Flag:** a route doc with a "422 — Zod validation error" line.
- **One route per `##` block**, separated by `---`. **Flag:** multiple routes merged into one block.
- **Stale `/v1` prefix**: existing route docs sometimes say `Base prefix: /v1/user` (e.g. `user.md:3`) — the actual prefix is `/user` (no `/v1`). The `*Specs.prefix` is authoritative. **Flag:** a new doc that copies the stale `/v1` prefix.

### `docs/flows/` — flow doc review checks

- **A cross-cutting feature needs a flow doc when existing ones have analogues.** A new scoring rule, upload path, or access-gating mechanism should have or extend a flow doc. **Flag:** a cross-cutting behavior implemented in code with no flow doc.
- **Flow docs describe the algorithm/sequence, not the code.** They are the reference a reviewer uses to verify handler logic. **Flag:** a flow doc that just restates the code.
- **Flow docs carry invariants the code must respect** (no self-signup, default password `${empId.toUpperCase()}@IE`, consuming routes must `promoteObject` after the DB row commits). **Flag:** code that violates a documented invariant without updating the flow doc.

### `docs/pages/` — page doc review checks

- **Pages docs prescribe information, not appearance.** "These facts are present on this screen," not how to arrange them. **Flag:** a page doc that dictates layout, or frontend code that omits information the page doc requires.
- **Domain-rule violations** (the five shared concepts from `pages/README.md` — see AGENTS.md §2). **Flag:** frontend code that shows answer keys to a trainee in a Test, that gates Published content incorrectly, that ignores per-Process scope of roles, or that reveals individual answer correctness in a Test.

### `docs/DEPLOYMENT.md`

- **`VITE_API_URL` is baked at build time** (line 104-109) — not a runtime setting. **Flag:** PRs treating it as runtime-configurable.
- **No branch protection by design** (line 158) — the `prod` environment's required reviewers is the only gate. **Flag:** PRs that weaken this without discussion.
- **Env var changes must update this file** alongside `env.ts` and the CI "Verify environment configuration" step. **Flag:** an env var added in `env.ts` with no `DEPLOYMENT.md` update.

### Docs and formatting

- **oxfmt ignores `*.md`** (`.oxfmtrc.json`) — markdown is not formatted by oxfmt; don't flag markdown formatting in PRs. **Flag:** a PR that reformats docs with oxfmt and produces a noisy diff.
- **No pre-commit hooks enforce doc updates** — keeping docs in sync is a review responsibility, not an automated one. **Flag:** relying on tooling to catch stale docs.

---

## 3. Spec Authoring (`shared/spec/`)

Beyond `AGENTS.md` §1:

- **Path params are snake_case; body/query fields are camelCase.** Path params use `_id` suffix (`process_id`, `content_id`, `task_id`, `batch_id`, `user_id`, `course_id`, `question_id`, `assignment_id`, `enrollment_id`, `item_id`, `session_id`, `trainee_id`). The one exception is `updateTagSpec` which uses bare `id` — do not propagate this. **Flag:** camelCase path params or snake_case body fields.
- **`.openapi("name")` drops the `Schema` suffix** and is lowercase/camelCase: `UserSchema` → `.openapi("user")`, `GeneratedSessionSchema` → `.openapi("generatedSession")`. Nested schemas used only inside another schema (e.g. `ItemSchema`, `ModuleSchema`) are **not** registered. **Flag:** `FooSchema.openapi("FooSchema")` or registering a nested-only schema.
- **Schemas with >2 fields are defined separately** (`shared/spec/README.md:38`); smaller ones can be inline. **Flag:** a 6-field body schema inlined into `createRoute`.
- **Request schemas are derived** from the shared entity schema via `.pick()` / `.extend()` / `.partial()`, never redefined. Update (PATCH) schemas always `.partial()`. **Flag:** `updateXReqSchema` with required fields, or a create schema that duplicates the entity's fields by hand.
- **`// # <route>` section comments** separate every route in a spec file. **Flag:** a new route added without one.
- **Every spec file must export `<name>Specs`** as `as const satisfies SpecGroup`. `dashboard.spec.ts` and `leaderboard.spec.ts` currently **lack this export** — this is a known gap, do not copy the pattern. **Flag:** new spec files without the `*Specs` export, or with a prefix that does not match the mount in `index.ts`.
- **Enums are imported from `shared/enums.ts`**, never inlined as string arrays when an enum exists. Known violations to **not** propagate: `question.spec.ts` inlines `["Objective","Subjective"]`, `["Draft","Published","Archived","Deleted"]`, `["Beginner","Intermediate","Advanced"]`; `process.spec.ts` inlines `["Admin","Trainer"]`; `generated-session.spec.ts` inlines publish statuses. **Flag:** any new `z.enum(["...","..."])` where a `*Values` array already exists.
- **`.refine()` for cross-field validation** — `resetPasswordReqSchema` (password match), `createAssignmentReqSchema` (taskId/contentId XOR), `createQuestionReqSchema` (options vs type), `assignTraineesReqSchema` (XOR). **Flag:** cross-field rules enforced only in the handler when they belong in the schema.
- **`.min(1, "...")` on arrays** for non-empty bulk operations (`enrollments`, `assigneeIds`, `answers`). **Flag:** a bulk endpoint accepting an empty array.
- **Availability checks** return `{ available: z.boolean() }` with 200 only — no error statuses (`user.spec.ts`, `content.spec.ts`, `task.spec.ts`, `question.spec.ts`, `course.spec.ts`). **Flag:** adding 404s to availability routes.
- **`z.iso.datetime()` for timestamps, `z.iso.date()` for dates, `z.uuid()` for IDs, `z.email()` (not `z.string().email()`), `z.url()` for URLs.** Prefer `z.int()` over `z.number().int()` in new specs (Zod 4 shorthand). Use `z.coerce.number().int()` for query params (strings → numbers). **Flag:** deprecated Zod types or `z.string()` where a richer type exists.
- **`.nullish()` / `.nullable()` / `.optional()`** are chosen deliberately: `nullish` for "absent or null", `nullable` for "always present, may be null", `optional` for "may be absent". **Flag:** `.optional()` on a DB column that is `NOT NULL` and always returned.
- **Don't add an `index.ts` re-exporting specs** — import directly from `"<route>.spec"`.

### Status code conventions

| Code | When                                                  | Notes                                                                                          |
|:-----|:------------------------------------------------------|:-----------------------------------------------------------------------------------------------|
| 200  | Reads, PATCH updates                                  |                                                                                                |
| 201  | Resource creation                                     | Body optional; empty 201 omits `content` key                                                   |
| 204  | Action with no body                                   | logout, block/unblock, forgot-password, reset-password, assign-course                          |
| 400  | **Only** "invalid or expired reset token"             | Sole use is `resetPasswordSpec`. Not for malformed JSON in this codebase                       |
| 401  | Auth failure                                          | Produced by `requireAuth`, not handlers; only `loginSpec` documents it                         |
| 403  | Permission denied                                     | Trainer/admin gates, upload use-case checks                                                    |
| 404  | Entity not found                                      | Use specific messages; combine ("X or Y not found") when ambiguity avoids leaking which entity |
| 409  | Duplicates                                            | "User already exists", "Tag already exists in this process"                                    |
| 422  | Zod validation failure **or** business-rule violation | Auto for Zod; handler sends for state-machine/cross-field rules                                |
| 502  | Upstream AI service error                             | Only `generateSessionSpec`                                                                     |

**Flag:** 400 used for anything other than the reset-token case; 401 documented in a handler spec; error responses with anything other than `{ message: string }`.

### Error response shape

- **Single shared `ErrorSchema = z.object({ message: z.string() })`** in `common.ts`. No error codes, no `details` arrays, no `code` field. **Flag:** custom error schemas.
- **`description` in a spec's error response is the human-readable contract**, not a message sent in the body. Be specific: "A user with this Employee ID already exists" not "Error". **Flag:** generic "Error" descriptions.
- **Combined 404 messages** ("Batch or Users not found", "User or process not found", "Enrollment or item not found") are deliberate — they avoid leaking which entity was missing. **Flag:** splitting these into two distinct 404s unless the leak is acceptable.

---

## 4. Backend Modules (`backend/src/modules/`)

Beyond `AGENTS.md` §3 (Backend Modules):

### Handler shape

- **`const xHandler: SafeRouteHandler<typeof xSpec> = async c => { ... }; xAPI.safeOpenapi(xSpec, xHandler);`** — handler declared as a const, registered on a separate line. Never inline. **Flag:** inline registration, or use of plain `.openapi()` instead of `.safeOpenapi()`.
- **Section separators are `// # <Route Name>`** in modules (see `AGENTS.md` Conventions & Style). Helpers sit under `// # Helpers`. **Flag:** a module using a different comment style.
- **`SafeOpenAPIHono` strips un-spec'd fields** from `c.json()` payloads at runtime (`route-typing.ts:117`). Returning a superset of the spec shape silently drops extra fields — this is **not** a substitute for a correct `map*` helper, but it is a safety net. **Flag:** relying on the wrapper to "fix" a wrong shape.

### Map helpers

- **`map<Entity>(row): SpecShape`** converts a DB row to the Zod spec shape: `Date` → `.toISOString()`, `null` → `?? undefined` for optional spec fields. **Flag:** handlers returning raw DB rows, or `null` where the spec expects `undefined`.
- **Helpers are sync unless they need their own DB fetch.** Only `mapContent` (`content.ts:23`) is async (fetches tags) — callers must `await Promise.all(rows.map(mapContent))`. **Flag:** making a map helper async without a DB fetch, or calling an async map without `await`.

### Pagination / filtering / search

- **Pagination pattern** is uniform and at the bottom of the handler, before the query:
  ```ts
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;
  ```
  No `total` / `hasMore` is returned (the analytics module is the sole exception). **Flag:** adding pagination metadata to a list response without updating the spec and docs.
- **Filtering** uses `and(...conditions)` where each optional filter is a ternary resolving to `undefined` (Drizzle ignores `undefined`). Multi-field search uses `or(ilike(a, q), ilike(b, q))`. **Flag:** manual `if (filter) conditions.push(...)` arrays, or `.where()` chains that drop `undefined` incorrectly.
- **Search** uses `ilike(field, \`%${query.query}%\`)`. The search query param is named `query` everywhere **except** `tag.ts` which uses `q` — do not propagate. **Flag:** new search endpoints using `q`.
- **N+1 avoidance** — when mapping a list where each row needs child data, use a `*Batch` helper returning `Map<id, ...>` (see `getTaskQuestionIdsBatch` in `task.ts:32-46`, `attachTagsBatch` in `question.ts:39-53`). **Flag:** a `for` loop with `await db...` inside, or `await Promise.all(rows.map(r => db.select...))` that fires one query per row.
- **`getTaskTags` in `analytics.ts:36-44`** is called in a loop (`analytics.ts:392-394, 580-582`) — a known N+1. Do not copy; flag new instances.

### Transactions

- **`generated-session.ts:62` is the only transaction in the codebase.** Multi-step writes elsewhere (course create with modules/items in `course.ts:168-195`, task create with questions in `task.ts:138-160`, question create with options/tags in `question.ts:95-129`, `acceptContentTags` in `tag.ts:177-213`) are sequential `await`s **without** a transaction. **Flag:** a PR that adds a multi-step write — ask whether atomicity matters, and whether the existing non-transactional pattern should be the default or whether this is the right place to introduce `db.transaction`.
- **`db.transaction(async tx => { ... })`** — use `tx` for all reads and writes inside. **Flag:** `db` (not `tx`) used inside a transaction callback.

### Dates and numbers

- **`Date` → ISO string** in `map*` via `.toISOString()`. Optional dates use `?.toISOString()`. **Flag:** returning `Date` objects, or hand-rolled date formatting.
- **Input dates** are converted with `new Date(body.x)` at insert; optional dates use `body.x ? new Date(body.x) : null`. **Flag:** passing raw string dates to Drizzle inserts.
- **`new Date()`** for "now" (not `Date.now()` as a column value, and not SQL `NOW()` except `auth.ts:191` which is the only raw SQL fragment). **Flag:** `sql\`NOW()\`` outside auth.
- **`percentageScore` is stored as a string** (`String(percentageScore.toFixed(2))` on write, `Number(...)` on read — `course.ts:720`, `assignment.ts:316`, `course.ts:142`). This round-trips a `numeric`/`decimal` column. **Flag:** changing this without a migration.

### Batch operations

- **Batch insert** via `.values(arrayOfObjects)`. **Batch validation** fetches existing IDs and compares counts: `existing.length !== ids.length` → 404. **Flag:** a batch insert without an existence check on referenced IDs.
- **`.returning()` order assumption** — `generated-session.ts:96` relies on Drizzle returning rows in input order to map them back to AI-generated questions by index. **Flag:** code that depends on `.returning()` order without a comment, or that sorts the result and breaks the index mapping.

### Naming

- **Handlers**: `<verb><Entity>Handler` (`getUsersByProcessHandler`, `createContentHandler`). Always `Handler` suffix.
- **APIs**: `<domain>API` (`userAPI`, `contentAPI`). Always `API` suffix.
- **Map helpers**: `map<Entity>`.
- **Params**: snake_case matching the spec (`process_id`, `content_id`).
- **Discarded destructured fields**: `_` prefix (`_modules`, `_questions`, `_options`).
- **Constants**: `UPPER_SNAKE_CASE` (`MAX_FILE_SIZE`, `UPLOAD_URL_TTL`, `JWT_SECRET`, `DIFFICULTY_MAP`).
- **Protected fields**: `protectedFields = ["...", "..."] as const` (`task.ts:169`, `question.ts:140`).

### Auth & permissions

- **`requireAuth` checks the `auth` cookie first, then `Authorization: Bearer`** (`middlewares/auth.ts:17-21`). JWT verification uses `jose` with `clockTolerance: 60` seconds. **Flag:** handlers reading auth from the header directly instead of `c.get("userId")`.
- **Only `userId` is set on the context** — roles are per-process and queried on demand via `isTrainerOrAdmin`. **Flag:** code expecting `c.get("roles")`.
- **Per-process role checks** use `isTrainerOrAdmin(userId, processId)` (`utils/general.ts:6`) — queries `user_processes`, returns true only for `Admin`/`Trainer`. **Flag:** a handler querying `user_processes` directly instead of using this helper.
- **Global `"All"` permission** in `users.permissions` bypasses per-process role checks. **Flag:** a permission check that doesn't account for `"All"`.
- **Default temp password** is `${empId.toUpperCase()}@IE` for all new users (`auth.ts:31`, `scripts/test-cache.ts:26`). **Flag:** changing this pattern without updating both places and the docs.

### External services

- **`autoTagContent` / `autoTagContentAsync`** (`utils/ai.ts:38,49`) — fire-and-forget; failures are caught and logged, never throw. **Flag:** awaiting `autoTagContentAsync` or letting its failure propagate.
- **`generateQuestions`** (`utils/ai.ts:53`) — **throws on non-OK**; the handler catches and returns 502 (`generated-session.ts:48-60`). **Flag:** calling `generateQuestions` without a try/catch that maps to 502.
- **Email** (`utils/email.ts`) — failures are caught and logged, never fail the request (`auth.ts:49-53,166-170`). The transporter hardcodes `service: "gmail"`; `SMTP_HOST`/`SMTP_PORT` env vars are **not used** despite being required. **Flag:** making email failure fail the request, or wiring up `SMTP_HOST`/`SMTP_PORT` without removing them from env or updating docs.
- **`loginUrl` in the registration template is hardcoded to `"/"`** (`email.ts:24`). **Flag:** changing this without a corresponding frontend route change.

### S3 / assets

- **`utils/s3.ts`** — shared `S3Client`, `getPublicUrl(s3Key)` (builds `${CLOUDFRONT_BASE_URL}/${s3Key}`), `promoteObject(s3Key)` (tags an object `status=claimed`). **Flag:** constructing S3 URLs by hand, or duplicating the `S3Client`.
- **Upload lifecycle**: objects are tagged `status=unclaimed` on presigned-upload (`asset.ts:42`), then `promoteObject` flips to `status=claimed` when attached to a real entity. **Flag:** uploads that don't set `unclaimed`, or attachments that don't call `promoteObject`.
- **`MAX_FILE_SIZE` = 200 MB, `UPLOAD_URL_TTL` = 600s** are hardcoded module constants (`asset.ts:18-19`), not env vars. **Flag:** moving these to env without discussion.
- **`checkPermission` per `useCase`** (`asset.ts:55-89`): `course-content` needs `Add Content`; `process-banner`/`process-profile-picture` need `Admin` on the process; `user-profile-picture` needs `Admin`/`Trainer` on any process; `All` bypasses all. **Flag:** new upload use cases without a permission branch.

---

## 5. Database & Migrations

Beyond `AGENTS.md` §5 (Database Layer):

- **Migrations are single transactions** — wrapped in `BEGIN; ... COMMIT;` (`shared/README.md:13-19`). Same-day multiples use `_N` suffix (`migration-2026-07-29_2.psql`). **Flag:** a migration without `BEGIN`/`COMMIT`, or that mixes DDL and DML in a way that can't roll back cleanly.
- **After a migration, update `effective-schema.psql`** to reflect the post-migration state. **Flag:** a migration PR that doesn't update `effective-schema.psql`.
- **Never modify Drizzle schema files to satisfy type checks or specs** (`AGENTS.md` §4). The Drizzle schema reflects the actual database. **Flag:** a Drizzle schema edit with no corresponding migration.
- **`noUncheckedIndexedAccess: true`** in `shared/tsconfig.json:22` — array/record access returns `T | undefined`. **Flag:** `arr[0]` used without a null check in shared code, or `as` casts that hide this.
- **DB pool**: `max: 1` in production, `5` in dev (`db/client.ts:11`) — Lambda warm starts reuse the container. **Flag:** code that assumes a multi-connection pool in production.
- **`drizzle/` at root is gitignored** auto-generated output. **Flag:** commits touching `drizzle/`.
- **`backend/openapi.json` is gitignored** (`backend/.gitignore`). **Flag:** committing it.

---

## 6. Frontend

Beyond `AGENTS.md` §10 (Frontend Guidelines):

### API calls

- **Three-state pattern** in every list/detail route: `items = $state<T[]>([])`, `loading = $state(true)`, `loadError = $state<string | null>(null)`. **Flag:** a list route missing one of these.
- **Fetch function shape**: set `loading = true` and clear `loadError` first, `try { ... } catch { loadError = "Unable to reach the server." } finally { loading = false }`. Success checks `res.status === 200` and casts `res.data as T[]`. Error messages are **hardcoded strings**, not from the API response. **Flag:** displaying `res.data.message` to the user for a load failure, or swallowing the catch silently.
- **Mutations use the toast system** (`toast.success`/`toast.error`) for feedback, not inline error state. **Flag:** a mutation that sets `loadError` instead of toasting.
- **204 and empty-201 return `{ status, data: null }`** (`call.ts:53-55`). **Flag:** code that calls `.json()` on a 204 response.
- **Same-origin cookies for auth** — no `Authorization` header set by default; `configureApiClient({})` can inject headers (`call.ts:15-17`, called in `main.ts:10`). **Flag:** frontend code manually attaching a Bearer token.

### State management

- **Svelte 5 runes only** — no Svelte 4 `writable`/`readable` stores. **Flag:** any `writable`/`readable`/`derived` (the Svelte 4 function) import.
- **`$derived` is preferred over `$effect`** (`AGENTS.md` §9). `$effect` is mainly for initial data fetch on mount: `$effect(() => { void fetchX(); })`. **Flag:** a `$effect` that could be a `$derived`, or a `$effect` used for derived state.
- **`*.svelte.ts` module-level singletons** export a getter returning the `$state` object (`auth.svelte.ts:63` `getAuth()`, `process.svelte.ts:36` `getProcessMap()`). Components call the getter at the top of `<script>` and use `$derived` to track fields. **Flag:** a singleton that exports the `$state` directly (breaks reactivity) or that re-creates state per import.
- **`bootstrap()` dedup pattern** (`auth.svelte.ts:37-49`) — one-time async init guard collapsing concurrent callers onto the same in-flight promise. **Flag:** a `bootstrap`-style function without dedup, or one that can be called concurrently and races.
- **`untrack(() => {...})`** initializes form state from props on mount without triggering reactivity (`ProcessForm.svelte:156-167`, `ContentForm.svelte:183-194`). **Flag:** `$effect` re-initializing form state on every prop change.
- **`ProcessContext`** (`lib/process/ProcessContext.svelte.ts`) uses `setContext`/`getContext` with a Symbol key to provide `process: () => Process | null` to children. **Flag:** passing `process` via props through many layers instead of context, or a context key that isn't a Symbol.

### Components

- **Props**: Svelte 5 `$props()` with `interface Props`. `interface Props extends HTMLButtonAttributes` for native elements (`Button.svelte:7`). **Flag:** Svelte 4 `export let` props.
- **Children**: Svelte 5 `Snippet` + `{@render children()}`. **Flag:** `<slot>` (Svelte 4).
- **Generics**: `<script lang="ts" generics="T extends ...">` for typed components (`TextInput.svelte`, `FilterPills.svelte`). **Flag:** `any` where a generic would work.
- **Two-way binding**: `$bindable()` for `value`/`invalid` on inputs (`TextInput.svelte:21`). **Flag:** `bind:value` on a component prop that isn't `$bindable`.

### Forms

- **Form state** is a grouped `$state` object: `let form = $state({ name: "", ... })`. **Flag:** a separate `$state` per field.
- **Per-field validation** uses **Zod Mini** (`zod/mini`), not full Zod, in `TextInput.svelte` and form components — `import { z as zMini } from "zod/mini"`. **Flag:** importing full `zod` for client-side form validation, or redefining spec schemas for form validation.
- **`TextInput` runs `schema.safeParse(value)` on every input** and shows the error only after `touched` (after first `onfocus`). **Flag:** forms that validate on submit only, or that show errors before interaction.
- **Cross-field validation** via `$derived` (`formValid = $derived(!invalid.name && ...)`). **Flag:** `$effect` for cross-field validity.
- **Submit**: `onsubmit={handleSubmit}` on the `<form>`, `e.preventDefault()` first, guard on `formValid`, `submitting` state, try/catch/finally with toast feedback. Multi-step forms use a `phase` state (`"uploading"` → `"saving"`). **Flag:** `onclick` on a submit button, or a submit handler without a loading guard.
- **Forms are modal components** with `{ mode: "create" | "edit", onClose, onSaved }` props. **Flag:** forms that navigate instead of closing, or that don't call `onSaved`.
- **Async title uniqueness check before create** (`ContentForm.svelte:88-98`). **Flag:** a create form that doesn't check uniqueness when the spec exposes a check-title route.

### Routing

- **`<a href={...}>` for all navigation** (`AGENTS.md` §9). Path building via `p("/route/:param", { params: {...} })`. **Flag:** `onclick` navigation, or `navigate()` where an `<a>` would work.
- **`navigate()` takes a literal path + params** (`AGENTS.md` §9): `navigate("/route/:param", { params: { param } })`. Do NOT wrap with `navigate(p(...))`. In `beforeLoad`, `throw navigate(...)` to redirect. **Flag:** `navigate(p(...))` or `navigate(variablePath)`.
- **Three levels of `hooks.ts`**: root (bootstraps auth, redirects unauthenticated to `/`, non-process routes to `/processes`), trainee (`process/[processCode]/hooks.ts` — `afterLoad` loads process map), manage (`manage/process/[processCode]/hooks.ts` — `beforeLoad` verifies process + Admin/Trainer role). **Flag:** a new top-level route namespace without updating `isProcessRoute` in root `hooks.ts`, or a manage route without a role check.
- **`{@attach isActiveLink({startsWith: true})}`** for active link styling in `Sidebar.svelte:186`. **Flag:** hand-rolled active-link logic.
- **`<svelte:head>`** for per-page titles. **Flag:** pages without a title.

### Styling

- **Tailwind CSS v4** with `@theme` design tokens in `lib/styles/design-system.tailwind.css`. Material Design 3-inspired token names (`primary`, `on-primary`, `primary-container`, `surface-container-*`, `error-container`, etc.). **Flag:** hardcoded colors that should be tokens, or non-design-system color values.
- **All styling is Tailwind utility classes** — no `<style>` blocks, no CSS modules, no scoped CSS. **Flag:** `<style>` blocks.
- **Fonts**: `font-display` (Space Grotesk), `font-body` (Mozilla Text/Hubot Sans). **Flag:** other font families.
- **Radii**: the design system defines `rounded-xs` (2px), `rounded-sm` (4px), `rounded-md` (6px) only. **Flag:** `rounded-lg`/`rounded-xl` or arbitrary radii — see `frontend/DESIGN.md`.
- **Icons**: `@lucide/svelte`. **Flag:** other icon libraries.
- **Layout**: page content wrapped in `<div class="px-8 py-10">`; grids use `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6`. **Flag:** different page padding.

### Error / loading UI

- **Loading skeletons** use `animate-pulse` with `bg-surface-container` or `bg-surface-container-high`. **Flag:** any skeleton not using one of these design-system `bg-` tokens.
- **Error banner** is consistently `<div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">` across the codebase. **Flag:** a different error banner style.
- **Empty state** is centered text in a `bg-surface-container` card, context-aware (admin vs trainee). **Flag:** generic "No data" empty states.
- **Bootstrap loading** — `layout.svelte` shows a loading state until `auth.bootstrapped`. **Flag:** pages that render content before bootstrap completes.

### Types

- **Never redefine API response types locally** (`AGENTS.md` §9). Derive from shared Zod schemas: `import type { XSchema } from "@lms/shared/spec/X.spec"` + `import type { z } from "zod"` + `type X = z.infer<typeof XSchema>`. **Flag:** a local `type User = { ... }` mirroring a spec.
- **Enum types** from `@lms/shared/enums`: `type TaskType = (typeof taskTypeValues)[number]`. **Flag:** `type TaskType = "Quiz" | "Simulation" | ...` literals.
- **`type` imports always** (`shared/tsconfig.json` has `verbatimModuleSyntax: true`). **Flag:** non-type imports used only for types.
- **Path aliases**: `@/` → `frontend/src/`, `@lms/shared/*` → `../shared/*`. **Flag:** relative imports crossing into `shared/` or deep `../../..` chains.

### Things to flag in frontend PRs

- **`$inspect`** is a dev-only debug rune — flag any committed `$inspect` calls.
- **Debounced search** uses a manual `setTimeout` with a `debouncedSearch` `$state` watched by a fetch `$effect` (`tasks.svelte:42-43,154`, `content/index.svelte:38-39,117`). **Flag:** a debounce library, or a debounce that fires on every keystroke.
- **PostHog analytics** is initialized in `main.ts:8`, user identified after login (`index.svelte:29`), reset on signOut (`session.ts`). Configured via `VITE_POSTHOG_KEY`/`VITE_POSTHOG_HOST`. **Flag:** tracking calls that don't reset on signOut, or new env vars without docs.

---

## 7. Cross-cutting

### Commands & tooling

- **`bun run quality` is `lint && fmt:check` — it does NOT include typecheck** (`package.json:19`). Typecheck is `bun run check` (separate). **Flag:** CI or PR descriptions that rely on `quality` to catch type errors.
- **`bun run check` runs backend + frontend checks, not shared** — shared has no check script. Frontend check is two passes: `svelte-check --tsconfig ./tsconfig.app.json --tsgo && tsgo -p tsconfig.node.json` (`frontend/package.json:10`). **Flag:** adding a shared check script without wiring it into root `check`.
- **Order: `fmt` → `check` → `lint`** (`AGENTS.md` §9). Do not run these through `bunx`/`npx`. **Flag:** PRs that ran only `lint:fix`.
- **oxfmt ignores `*.md` and `dist/`** (`.oxfmtrc.json`). Markdown is **not formatted** — don't run oxfmt on docs. **Flag:** a PR that reformats docs.
- **oxlint is zero-config** — there is no `.oxlintrc.json`. Linting uses default rules. **Flag:** adding an oxlint config without discussion.
- **No pre-commit hooks** — all enforcement is CI or manual. **Flag:** PRs adding `.husky/` or `lint-staged` without discussion.

### Workspace & package layout

- **There are 4 workspaces**: `frontend`, `backend`, `shared`, `ai` (`package.json:5`). **Flag:** PRs that assume 3.
- **`ai/` is a Python service** (the `AI_SERVICE_URL` target) with its own `package.json` and `uv` tooling. **Flag:** JS/TS changes that should live in `ai/`, or vice versa.
- **`shared/index.ts` is a placeholder** (`console.log("Hello via Bun!")`). Real imports use submodules (`@lms/shared/spec/*`, `@lms/shared/enums`). **Flag:** adding a real export to `shared/index.ts`.
- **`shared/package.json` has `"module": "index.ts"`** — the placeholder entry point. **Flag:** changing this without updating all consumers.

### Env vars

Beyond `AGENTS.md` §8 (which now lists `CORS_ORIGINS`, `AWS_CF_KEY_PAIR_ID`, `AWS_CF_PRIVATE_KEY`, and `VALKEY_LOGICAL_DB`):

- `PORT`: `env.ts` defaults to `3000` (dev); the Dockerfile overrides to `8080` for the Lambda Web Adapter. The frontend dev proxy targets `localhost:3000`. **Flag:** code that hardcodes any of these, or changes one without updating the others.

**Flag:** PRs that add env vars without updating `env.ts`, `docs/DEPLOYMENT.md`, and the CI "Verify environment configuration" step.

### CI

- **`build-check.yml` runs only for dependabot PRs** (`if: github.actor == 'dependabot[bot]'`). It does **not** run on regular PRs. **Flag:** relying on CI to gate a human PR — review must run `fmt`/`check`/`lint` locally.
- **`security.yml` runs on every push** — gitleaks (full history), `bun audit` (CRITICAL is a hard gate, HIGH is advisory), `uv audit` (advisory). **Flag:** PRs that introduce a CRITICAL dependency vuln, or that add secrets without considering gitleaks.
- **No branch protection** — anyone who can run the workflow can deploy to prod from any branch (`docs/DEPLOYMENT.md:158`). The only gate is the `prod` environment's required reviewers. **Flag:** PRs that weaken this.
- **Deploy workflows are `workflow_call` only** — not directly runnable. `initial-workflow-run.yml` is the only `workflow_dispatch` entry point. **Flag:** adding a `workflow_dispatch` trigger to a deploy workflow.
- **`.trivyignore`** accepts only CRITICAL/HIGH with no safe fix, each entry must state reason/exposure/exit plan, quarterly review (next: 2026-11-01). **Flag:** adding a LOW/MEDIUM to `.trivyignore`, or an entry without the required fields.

### Backend build & deploy

- **Backend Dockerfile uses the AWS Lambda Web Adapter** (`public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0`) — Bun has no native Lambda RIC, so LWA translates HTTP → Lambda. Runtime is `bun run index.js` (the default export), **not** `handler`. **Flag:** PRs that remove the default export, or that break the LWA contract.
- **`NODE_ENV=production` is the default in the Dockerfile** — docs are hidden if `NODE_ENV` is unset. **Flag:** PRs that gate prod behavior on `NODE_ENV === "development"` only.
- **`backend/package.json` `deploy` script is broken** — typo `concurrenctly` and a hardcoded Lambda function name `hello`. Real deploys go through CI. **Flag:** PRs that "fix" this without pointing at the CI workflow, or that rely on it.
- **`VITE_API_URL` is baked at build time** — changing it requires a rebuild (`docs/DEPLOYMENT.md:104-109`). **Flag:** PRs treating it as a runtime setting.

### Things to never do

- **Never modify Drizzle schema files to satisfy type checks or specs** — schema reflects the actual DB. Write a migration first, ask the user to run it, then update the schema.
- **Never run migrations yourself** — ask the user.
- **Never add `multipart/form-data` routes** — files go direct to S3 via presigned URLs.
- **Never depend on `Bun.*` APIs** — keep the runtime swappable.
- **Never add barrel `index.ts` re-exports** — import directly from source files.
- **Never use MongoDB ObjectIds** — everything is UUID.
- **Never bypass `safeOpenapi()`** with plain `.openapi()`.
- **Never commit `frontend/src/api/api-client.ts`** (gitignored, generated) or `backend/openapi.json` (gitignored).
- **Never redefine API response types in the frontend** — derive from shared Zod schemas.
