import { createMiddleware } from "hono/factory";
import { jwtVerify } from "jose";

import env from "../config/env.ts";

const JWT_SECRET = new TextEncoder().encode(env.JWT_SECRET_KEY);

export const requireAuth = createMiddleware(async (c, next) => {
    const authHeader = c.req.header("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return c.json({ message: "Unauthorized" }, 401);
    }

    const token = authHeader.slice(7);
    try {
        const { payload } = await jwtVerify(token, JWT_SECRET, { clockTolerance: 60 });
        c.set("userId", payload.sub as string);
        c.set("role", (payload.role as string) ?? "trainee");
        await next();
    } catch {
        return c.json({ message: "Unauthorized" }, 401);
    }
});
