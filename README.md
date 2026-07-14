# lms

A mono repo for the Learning Management System

This is a *flat* monorepo - it does not follow the "traditional" apps/packages layout.
It has 3 main packages:
```
.
├── backend
│   ├── package.json
│   ├── src/
│   └── README.md
├── frontend
│   ├── index.ts
│   ├── package.json
│   └── README.md
├── shared
│   ├── api-client-plugin/
│   ├── spec/
│   ├── index.ts
│   ├── package.json
│   └── README.md
├── docs/
├── package.json
└── README.md
```

The `backend` and `frontend` are "apps" whereas `shared` is a "library"/"package".

## Tech Stack
- JS runtime/package manager: `bun`
  
  `bun` is significantly faster than `Node.js` and `npm`. Moreover, it **deduplicates** packages - i.e. will symlink packages inside child `node_modules/` to that package in the root `node_modules/`.
- Using `oxc` tools (`oxfmt` + `oxlint`) for formatting and linting.
- `vite` for the frontend.
- Some commands are defined in the `package.json` scripts.


## Setup
Just run `bun install` at the root, I've wired everything up to have a great DX.

## Run
You can simply run this at the root:
```bash
bun run dev
```

If you want more control/separate logs, just run `bun run dev` in the frontend and backend folders, in two terminals.

## Frontend and Backend Interop

The frontend and backend share a single API contract defined in `shared/spec/*.spec.ts`. Neither side imports from the other. Both import from `shared`.

### The contract

Each spec file defines routes using `@hono/zod-openapi`'s `createRoute()`, with Zod schemas for request bodies, params, query, and every response status code. Each file also exports a `*Specs` object that pairs a mount prefix with the list of routes.

### Backend

The backend imports specs from `shared/spec` and implements handlers using `SafeOpenAPIHono.safeOpenapi(spec, handler)`. This enforces the response contract at runtime: validates outbound JSON against the Zod schema, rejects undocumented status codes. Routes are mounted in `index.ts` using `*Specs.prefix`. No hardcoded paths, no drift.

### Frontend

A Vite plugin (`shared/api-client-plugin`) generates a typed API client from the same specs. The plugin scans `shared/spec/` for `*Specs` exports and produces a client where:

- Input types come from `z.input` on the spec's request schemas.
- Response types come from `z.infer` on each status code's schema, as a discriminated union with literal status codes.
- Call sites use semantic names: `client.auth.login.$post(...)` and `client.content.$get(...)` instead of `client.auth["forgot-password"].$post()` and `client.content[":content_id"].$get()`.

The generated file (`frontend/src/api/api-client.ts`) is gitignored. It regenerates on dev server start and on spec file changes.

### Design decisions

**Why not Hono RPC?**
Hono RPC gives you a typed client with zero codegen, but it requires the frontend to import `typeof app` from the backend. That creates a type-level dependency from frontend to backend. The architecture keeps the frontend depending on `shared` only. This is fine, because the dependency is type only and is removed at typescript compile-time.
Perhaps more importantly, Hono RPC produces URL-literal call sites with bracket notation for hyphens and path params, which are awkward to use. For example the calls `client.auth["forgot-password"].$post()` and `client.content[":content_id"].$get()` mentioned above.

**Why not OpenAPI codegen (hey-api, openapi-fetch)?**
Those tools generate types from `openapi.json`, producing a second representation of the contract. The generated Zod schemas would duplicate the ones in `shared/spec`. The plugin reads the actual Zod schemas from `shared/spec` directly. One source of truth.

**Why a Vite plugin instead of a CLI tool?**
The plugin regenerates on file change during dev, so the client stays in sync with the specs. No separate build step to forget. The plugin uses Vite's SSR module loader.

See `shared/api-client-plugin/README.md` for implementation details.
