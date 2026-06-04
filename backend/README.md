# lms-backend

This is the backend implementation.
The API surface/contracts are defined in `@lms/shared/spec` (not this package).

We are currently using `hono` with the `@hono/zod-openapi` plugin to build a type-safe, validated REST API.
We are using `drizzle` as the ORM. All the DB `SQL` schemas are defined in `@lms/shared/db`. All the `drizzle` types (auto-inferred from the DB) are defined in `./src/drizzle`.

The business logic is divided into `modules/`.

On running the build script, the project along with all its (tree-shaken) dependencies will be "compiled" into a single javascript file, which reduces cold start times for AWS Lambda.

## src/db
`drizzle-kit` can auto-generate ORM schemas by introspecting the postgres database.

I've performed this and organized the schemas as such:
```
backend/src/db
└── schema
    ├── content_questions.ts
    ├── enums.ts
    ├── jointables.ts
    ├── tasks_assignments_courses.ts
    └── users_processes.ts
```
- `enums.ts` : Contains all enums used throughout the DB.
- `users_processes.ts` : Defines the user and process tables. Has no other dependencies
- `content_questions.ts` : Defines the content, question and tags tables. These depend on users and processes.
- `tasks_assignments_courses.ts` : Defines the tasks, assignments and courses tables. These depend on all previously defined tables.
- `jointables.ts`: Contains the relationships in between tables through join tables.


### Instructions for Humans and Agents
1. ONLY use the `SafeOpenAPIHono` and `SafeRouteHandler` classes to implement the pre-defined specs as in the example below.

Example:
```ts
import { SafeOpenAPIHono, SafeRouteHandler } from "../utils/route-typing";
import { forgotPasswordSpec } from "@lms/shared/spec/auth.spec";

export const authAPI = new SafeOpenAPIHono();

const forgotPasswordHandler: SafeRouteHandler<typeof forgotPasswordSpec> = async (c) => {
	if (something) {
    	return c.json({ message: "not right" }, 422);
	}
    return c.body(null, 204);
}

authAPI.safeOpenapi(forgotPasswordSpec, forgotPasswordHandler)
```
2. Don't depend on `Bun.*` libraries even though we are on the bun runtime - we don't want dependencies that prevent us to change runtimes easily if the need be.
3. Avoid "barrel" export files and import directly from the resource that defines what you want to access. For example,
```ts
import { users } from './db/schemas/users_processes';
```
4. Use `// # <route>` comments to separate sections. Keep the file organized.
