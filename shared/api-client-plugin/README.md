# `@lms/shared/api-client-plugin`

A Vite plugin that generates a fully typed API client for the frontend from the Zod schemas in `shared/spec`.

## What it does

1. Scans `shared/spec/` for `*.spec.ts` files
2. Loads each file via Vite's SSR module loader (`server.ssrLoadModule`), which handles TypeScript and extensionless imports
3. Finds `*Specs` exports (objects with `{ prefix, routes }`)
4. For each route, generates a typed function with:
   - **Input types** from `z.input` on the spec's request schemas (params, body, query)
   - **Response types** from `z.infer` on each documented status code's schema, as a discriminated union with literal status codes
5. Collects the route's **array-typed query keys** (see "Array query params" below) and emits them as a literal argument to `callImpl`
6. Writes the generated file to `frontend/src/api/api-client.ts`

The generated file is gitignored. It regenerates on dev server start and whenever a `*.spec.ts` file changes (HMR triggers regeneration).

## Configuration

In `frontend/vite.config.ts`:

```ts
import { apiClientPlugin } from "@lms/shared/api-client-plugin";

export default defineConfig({
  plugins: [
    svelte(),
    apiClientPlugin({
      output: "src/api/api-client.ts",
    }),
  ],
});
```

- `output` — path (relative to frontend root) where the generated client is written

The spec directory and the import specifier used in the generated file are derived from this
package's own location and `package.json` `name` — no configuration needed, and the generated
imports use the installed package name (e.g. `@ienergizer-ai/lms-shared` when installed from a registry).

## How route names are derived

The plugin builds a **nested object tree** from each route's path (without prefix). It splits the path on `/`, drops `{param}` segments, camelCases each remaining segment, and nests them: intermediate segments become child objects, and the final segment holds the route as a `$method` property. Segments that share a prefix naturally group together under the same node.

| Path | Client access (relative to group) |
|---|---|
| `/login` | `.login.$post(...)` |
| `/forgot-password` | `.forgotPassword.$post(...)` |
| `/check-title/{process_id}` | `.checkTitle.$post(...)` |
| `/batch/create/{process_id}` | `.batch.create.$post(...)` |
| `/progress/{enrollment_id}/start/{item_id}` | `.progress.start.$patch(...)` |
| `/{content_id}` (param-only) | `.$get(...)` (the method, as a bare function on the group) |

**Param-only routes** (where all segments after the prefix are `{param}`) flatten to `$method` directly on the group object — called as `client.content.$get(input)`.

**Named routes** are objects with `$method` properties — called as `client.content.create.$post(input)`.

**Shared prefixes nest**: `/enrollments/user/{process_id}/{user_id}` and `/enrollments/process/{process_id}` both produce entries under `client.<group>.enrollments.user` and `client.<group>.enrollments.process` respectively.

## Array query params

Hono's query validator (`c.req.queries()`) only produces an **array** for a query key that occurs **2+ times** in the URL — a key that occurs once is passed to Zod as a plain string, which fails a `z.array(...)` schema. So array-typed query params have a specific wire format that the fetch wrapper must follow:

- `["a", "b"]` → `?tagIds=a&tagIds=b` (repeated key)
- `["a"]` → `?tagIds=a&tagIds=a` (key twice with the same value — the only way to get Hono to parse an array; backend handlers must be duplicate-insensitive, e.g. `inArray` filters are)
- `[]` → key omitted entirely (so the schema's `.optional()` passes)

To serialize this correctly, the plugin introspects each route's query Zod schema at generation time (`arrayQueryKeys()`), unwrapping `optional`/`nullable`/`default`/`pipe` wrappers around each field to find keys whose underlying type is `ZodArray`. The collected keys are emitted as a literal in the generated call:

```ts
// Generated — tagIds declared as z.array(z.uuid()).optional() in the spec
$get: (input: { ... }) => callImpl<...>("/question", "/process/{process_id}", "GET", input, ["tagIds"]),
```

`callImpl` receives them as its `arrayQueryKeys` parameter and uses them (not runtime `Array.isArray` checks) to decide the encoding — serialization is driven by the spec-declared type. Any future spec that adds an array query key gets correct encoding automatically, with no frontend changes.

## Collision behavior

If two routes in the same group produce the same derived key (e.g. two paths that collapse to the same non-param segments), the plugin **silently overwrites** — the last route processed wins. This is an API design issue (two routes mapping to the same key), not a plugin bug. Fix it by keeping route paths distinct so their derived keys differ.

## How types are preserved

The generated file uses **concrete type expressions** per spec — no generic type helpers that would widen through `RouteConfig`'s string index signature:

```ts
// Generated — each z.infer resolves to the actual schema's output type
login: { $post: (input: {
    json: z.input<(typeof loginSpec)["request"]["body"]["content"]["application/json"]["schema"]>
}): Promise<
    | { status: 200; data: z.infer<(typeof loginSpec)["responses"]["200"]["content"]["application/json"]["schema"]> }
    | { status: 401; data: z.infer<(typeof loginSpec)["responses"]["401"]["content"]["application/json"]["schema"]> }
    | { status: 422; data: z.infer<(typeof loginSpec)["responses"]["422"]["content"]["application/json"]["schema"]> }
> => callImpl<...>("/auth", "/login", "POST", input) },
```

Literal status codes are preserved because the generated code indexes `responses["200"]`, `responses["401"]` etc. directly — no generic `keyof R["responses"]` that would widen to `string | number`.

## Runtime

The generated client delegates to `frontend/src/api/call.ts`, which provides:

- `callImpl<T>(prefix, path, method, input, arrayQueryKeys?)` — a generic fetch wrapper that:
  - Builds the URL as `/api${prefix}${path}` (same-origin; the `/api` prefix is stripped by CloudFront before forwarding to Lambda)
  - Substitutes `{param}` placeholders in the path with values from `input.param`
  - Builds query string from `input.query`, encoding spec-declared array keys as repeated params (see "Array query params")
  - Serializes `input.json` as the request body
  - Returns `{ status, data }` cast to the generated type `T`
- `configureApiClient({ headers })` — sets default headers sent with every request (e.g. for auth tokens). Cookies attach automatically via same-origin semantics.

## Why not Hono RPC?

Hono RPC (`hono/client`'s `hc<AppType>`) provides a typed client with zero codegen, but it requires the frontend to import `typeof app` from the backend package. This creates a type-level dependency from frontend → backend, which breaks the architecture's principle that the frontend depends only on `shared`.

Additionally, Hono RPC's call shape mirrors the URL literally — `client.auth["forgot-password"].$post()` and `client.content[":content_id"].$get()` — which is awkward for hyphenated paths and path params.

## Why not OpenAPI codegen (hey-api, openapi-fetch, etc.)?

Those tools generate types from `openapi.json`, creating a second representation of the API contract. The generated Zod schemas would be duplicates of the ones in `shared/spec`. This plugin uses the actual Zod schemas from `shared/spec` directly — one source of truth, no duplication.
