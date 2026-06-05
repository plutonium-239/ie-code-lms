import { OpenAPIHono } from "@hono/zod-openapi";
import { handle } from "hono/aws-lambda";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { requireAuth } from "./middlewares/auth";
import { authAPI } from "./modules/auth";
import { processAPI } from "./modules/process";

declare module "hono" {
    interface ContextVariableMap {
        userId: string;
        role: string;
    }
}

// using SafeOpenAPIHono doesn't matter here because this is just chaining routers together
const app = new OpenAPIHono();
app.use(logger()).use(cors());

app.route("/auth", authAPI);
app.use("/process/*", requireAuth);
app.route("/process", processAPI);

export const handler = handle(app);
export default app;
