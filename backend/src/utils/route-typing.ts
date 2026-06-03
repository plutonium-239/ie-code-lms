import { OpenAPIHono, RouteConfig, RouteHandler } from "@hono/zod-openapi";
import { Env, Schema, TypedResponse } from "hono";
import { z } from "zod";

type ParseStatus<T> = T extends number ? T : T extends `${infer N extends number}` ? N : any;

type SafeResponse<R extends RouteConfig> = {
    [Status in keyof R["responses"]]: R["responses"][Status] extends {
        content: { "application/json": { schema: infer Schema } };
    }
        ? Schema extends z.ZodType
            ? Response & TypedResponse<z.infer<Schema>, ParseStatus<Status>, "json">
            : never
        : Response & TypedResponse<unknown, ParseStatus<Status>, any>;
}[keyof R["responses"]];

export type SafeRouteHandler<R extends RouteConfig> = (
    c: Parameters<RouteHandler<R>>[0],
) => SafeResponse<R> | Promise<SafeResponse<R>>;

export class SafeOpenAPIHono<
    E extends Env = any,
    S extends Schema = any,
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

        const runtimeValidatedHandler = async (c: any, next: any) => {
            const originalJson = c.json.bind(c);

            c.json = (object: any, status: number = 200, headers: any) => {
                const statusStr = status.toString();

                // 1. Check if this specific HTTP status code is even documented in the spec
                const specForStatus = route.responses?.[statusStr];
                if (!specForStatus) {
                    console.error(
                        `🚨 [API Contract Breach] Undocumented HTTP Status Code!\n` +
                            `Route: ${route.method.toUpperCase()} ${route.path}\n` +
                            `Detail: Handler attempted to return an undocumented HTTP ${status} status via c.json().`,
                    );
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
                        console.error(
                            `🚨 [API Contract Breach] Outbound response failed schema validation!\n` +
                                `Route: ${route.method.toUpperCase()} ${route.path} (Status: ${status})\n` +
                                `Errors:`,
                            JSON.stringify(result.error.format(), null, 2),
                        );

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
                    console.error(
                        `🚨 [API Contract Breach] Mismatched Content-Type!\n` +
                            `Route: ${route.method.toUpperCase()} ${route.path}\n` +
                            `Detail: c.json() was called for status ${status}, but the OpenAPI specification defines no JSON payload for this response.`,
                    );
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
