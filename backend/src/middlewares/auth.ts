import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { jwtVerify } from "jose";

import env from "../config/env.ts";

const JWT_SECRET = new TextEncoder().encode(env.JWT_SECRET_KEY);

declare module "hono" {
    interface ContextVariableMap {
        userId: string;
    }
}

export const requireAuth = createMiddleware(async (c, next) => {
    const token =
        getCookie(c, "auth") ??
        (() => {
            const authHeader = c.req.header("Authorization");
            return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
        })();

    if (!token) {
        return c.json({ message: "Unauthorized" }, 401);
    }

    try {
        const { payload } = await jwtVerify(token, JWT_SECRET, { clockTolerance: 60 });
        c.set("userId", payload.sub as string);
        await next();
    } catch {
        return c.json({ message: "Unauthorized" }, 401);
    }
});
