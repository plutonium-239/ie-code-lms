# lms-backend

This is the backend implementation.
The API surface/contracts are defined in `@lms/shared/spec` (not this package).

We are currently using `hono` with the `@hono/zod-openapi` plugin to build a type-safe, validated REST API.
We are using `drizzle` as the ORM. All the DB `SQL` schemas are defined in `@lms/shared/db`. All the `drizzle` types (auto-inferred from the DB) are defined in `./src/drizzle`.

The business logic is divided into `modules/`.

On running the build script, the project along with all its (tree-shaken) dependencies will be "compiled" into a single javascript file, which reduces cold start times for AWS Lambda.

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