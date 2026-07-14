# `@lms/shared/spec`

This module defines the OpenAPI spec for the LMS API.
On the backend, this will be used to construct the routers and to validate the requests passed to it.
On the frontend, this will be used to construct a valid client and more importantly, ensure type safety for received data.

Each spec file also exports a `*Specs` object that pairs the mount prefix with the list of routes:

```ts
import type { SpecGroup } from "./common";

export const authSpecs = {
    prefix: "/auth",
    routes: [registerSpec, loginSpec, forgotPasswordSpec, resetPasswordSpec],
} as const satisfies SpecGroup;
```

The backend uses `*Specs.prefix` for mounting routes in `index.ts`.
The frontend's Vite plugin uses `*Specs` to generate the typed API client.
See `shared/api-client-plugin/README.md` for details on the client generation.

The way to import any of these specs is:

```ts
import { registerSpec } from "@lms/shared/spec/auth.spec";
```

Don't define an `index.ts` file that re-exports the same entities.

The way these are broken down into modules is based on what the final return type semantically is. 
For example, the route `/user/process/:process_id` returns all users enrolled in a process - that is why it is under `/user`.

### General Instructions (for Humans and Agents)

1. Define generic schemas in `common.ts`
2. Make route-specific files named `<route>.spec.ts`. For example, `auth.spec.ts`.
3. In these route spec files, use `createRoute` to start a route definition and use `zod` to define the data structure expected for requests and responses. (refer to example below)
4. If the schema has more than 2 fields, define it separately (like) the `registerReqSchema`, otherwise inline it.
5. Define paths without any prefixes.
6. Use semantically correct HTTP status codes.
   - Use 409 for indicating duplicate entries
   - Use 422 for Zod validation failed (not 400 - that is for malformed JSON)
7. Don't add a status/message where an HTTP status code suffices. (for example, most requests that return HTTP 20x)
8. For errors, a simple ErrorSchema has been defined for you in `common.ts`.
9. Export only the complete route spec.
10. Add descriptions to paths. Note that this is not a message sent along with the resposne.
11. Use `// # <route>` comments to separate sections. Keep the file organized.
12. Don't use deprecated types like `z.string().email()` - instead use `z.email()`

```ts
import { createRoute } from "@hono/zod-openapi";
import { z } from "zod";
import { ErrorSchema } from "./common";

// # register

const registerReqSchema = z.object({
  name: z.string(),
  email: z.email(),
  empId: z.string(),
  role: z.enum(["Admin", "Trainer", "Trainee"]),
  mobile_number: z.string().optional(),
  permissions: z.array(z.enum(["Add Users", "Assign Tasks", "Review Tasks", "Add Content", "All"])).optional(),
  process_id: z.array(z.uuidv4()).optional(),

  password: z.string().optional(),
});

export const registerSpec = createRoute({
  method: "get",
  path: "/register",
  request: { body: { content: { "application/json": { schema: registerReqSchema } } } },
  responses: {
    201: { description: "A new user is registered succcesfully" }, // no body
    409: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "A user with this email or Employee ID already exists",
    },
    422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
  },
  description: "Register a new user",
});
```
