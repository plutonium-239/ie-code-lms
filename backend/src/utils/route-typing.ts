import { OpenAPIHono } from "@hono/zod-openapi";
import type { RouteConfig, RouteHandler } from "@hono/zod-openapi";
import { captureException } from "@sentry/bun";
import type { Context, ContextVariableMap, Env, Schema, TypedResponse } from "hono";
import { z } from "zod";

type ParseStatus<T> = T extends number ? T : T extends `${infer N extends number}` ? N : any;

type SafeResponse<R extends RouteConfig> = {
    [Status in keyof R["responses"]]: R["responses"][Status] extends {
        content: { "application/json": { schema: infer Schema } };
    }
        ? Response & TypedResponse<z.infer<Schema>, ParseStatus<Status>, "json">
        : Response & TypedResponse<unknown, ParseStatus<Status>, any>;
}[keyof R["responses"]];

// Extract the JSON data type required for a given status code from the route config
// z.infer<T> in Zod 4 pattern-matches on { _zod: { output: any } } and returns
// T["_zod"]["output"], or unknown if T is not a Zod type. No z.ZodType guard needed.
type JsonDataForStatus<R extends RouteConfig, Status> = Status extends keyof R["responses"]
    ? R["responses"][Status] extends { content: { "application/json": { schema: infer Schema } } }
        ? z.infer<Schema>
        : unknown
    : unknown;

// Env whose Variables resolve to the module-augmented ContextVariableMap,
// matching what bare Context (Context<any>) uses internally via IsAny.
// This ensures SafeContext is assignable to Context<any, any, {}> so that
// helpers like setCookie(c, ...) and deleteCookie(c, ...) type-check.
type AppEnv = { Variables: ContextVariableMap & Record<string, any> };

// A context where c.json() is overloaded per documented status code,
// constraining its data argument to z.infer<ResponseSchema> for that status.
// get/set/var are overridden to use ContextVariableMap instead of the route's
// Env (which resolves Variables to `object | undefined`, breaking assignability
// to bare Context).
type SafeContext<R extends RouteConfig> = Omit<Parameters<RouteHandler<R>>[0], "json" | "get" | "set" | "var"> & {
    get: Context<AppEnv>["get"];
    set: Context<AppEnv>["set"];
    var: Context<AppEnv>["var"];
    json: <Status extends keyof R["responses"] & (string | number)>(
        data: JsonDataForStatus<R, Status>,
        status: Status extends `${infer N extends number}` ? N : Status,
        headers?: any,
    ) => SafeResponse<R>;
};

export type SafeRouteHandler<R extends RouteConfig> = (c: SafeContext<R>) => SafeResponse<R> | Promise<SafeResponse<R>>;

export class SafeOpenAPIHono<
    E extends Env = any,
    S extends Schema = {},
    BasePath extends string = "/",
> extends OpenAPIHono<E, S, BasePath> {
    public safeOpenapi<R extends RouteConfig>(route: R, handler: SafeRouteHandler<R>, hook?: any) {
        const responseSchemas: Record<string, z.ZodType> = {};

        if (route.responses) {
            for (const [status, resConfig] of Object.entries(route.responses)) {
                if (resConfig && typeof resConfig === "object" && "content" in resConfig) {
                    const content = (resConfig as any).content;
                    if (content?.["application/json"]?.schema) {
                        responseSchemas[status] = content["application/json"].schema as z.ZodType;
                    }
                }
            }
        }

        const runtimeValidatedHandler = async (c: any, _next: any) => {
            const originalJson = c.json.bind(c);

            c.json = (object: any, status: number = 200, headers: any) => {
                const statusStr = status.toString();

                // 1. Check if this specific HTTP status code is even documented in the spec
                const specForStatus = route.responses?.[statusStr];
                if (!specForStatus) {
                    const message =
                        `🚨 [API Contract Breach] Undocumented HTTP Status Code!\n` +
                        `Route: ${route.method.toUpperCase()} ${route.path}\n` +
                        `Detail: Handler attempted to return an undocumented HTTP ${status} status via c.json().`;
                    console.error(message);
                    captureException(new Error(message));
                    return originalJson(
                        {
                            error: "Internal Server Error",
                            message: "API contract violation: Undocumented status code.",
                        },
                        500,
                        headers,
                    );
                }

                const schema = responseSchemas[statusStr];

                // 2. If the status is documented and has a JSON schema, validate the payload structure
                if (schema) {
                    const result = schema.safeParse(object);

                    if (!result.success) {
                        const issues = z.treeifyError(result.error);
                        const message =
                            `🚨 [API Contract Breach] Outbound response failed schema validation!\n` +
                            `Route: ${route.method.toUpperCase()} ${route.path} (Status: ${status})\n` +
                            `Errors: ${JSON.stringify(issues, null, 2)}`;
                        console.error(message);
                        captureException(new Error(message));

                        return originalJson(
                            {
                                error: "Internal Server Error",
                                message: "Outbound payload failed schema validation constraints.",
                            },
                            500,
                            headers,
                        );
                    }

                    // Strip out fields not explicitly allowed by the Zod schema
                    return originalJson(result.data, status, headers);
                }

                // 3. If the status is documented but has no JSON body spec (like an HTTP 204)
                const expectsJson = !!(specForStatus as any).content?.["application/json"];
                if (!expectsJson) {
                    const message =
                        `🚨 [API Contract Breach] Mismatched Content-Type!\n` +
                        `Route: ${route.method.toUpperCase()} ${route.path}\n` +
                        `Detail: c.json() was called for status ${status}, but the OpenAPI specification defines no JSON payload for this response.`;
                    console.error(message);
                    captureException(new Error(message));
                    return originalJson(
                        { error: "Internal Server Error", message: "API contract violation: Content-Type mismatch." },
                        500,
                        headers,
                    );
                }

                return originalJson(object, status, headers);
            };

            return handler(c);
        };

        return this.openapi(route, runtimeValidatedHandler as any, hook);
    }
}
