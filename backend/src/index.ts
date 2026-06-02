import { OpenAPIHono } from "@hono/zod-openapi";
import { handle } from "hono/aws-lambda";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { authAPI } from "./modules/auth";

// using SafeOpenAPIHono doesn't matter here because this is just chaining routers together
const app = new OpenAPIHono();
app.use(logger()).use(cors());

app.route("/auth", authAPI);

export const handler = handle(app);
export default app;
