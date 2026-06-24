import { OpenAPIHono } from "@hono/zod-openapi";
import { handle } from "hono/aws-lambda";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { requireAuth } from "./middlewares/auth";
import { authAPI } from "./modules/auth";
import { contentAPI } from "./modules/content";
import { generatedSessionAPI } from "./modules/generated-session";
import { processAPI } from "./modules/process";
import { questionAPI } from "./modules/question";
import { tagAPI } from "./modules/tag";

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
app.use("/content/*", requireAuth);
app.route("/content", contentAPI);
app.use("/question/*", requireAuth);
app.route("/question", questionAPI);
app.use("/generated-session/*", requireAuth);
app.route("/generated-session", generatedSessionAPI);
app.use("/tag/*", requireAuth);
app.route("/tag", tagAPI);

export const handler = handle(app);
export default app;
