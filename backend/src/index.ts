import { OpenAPIHono } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import { handle } from "hono/aws-lambda";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import scalarConfig from "./config/scalar.config";
import { requireAuth } from "./middlewares/auth";
import { assignmentAPI } from "./modules/assignment";
import { authAPI } from "./modules/auth";
import { contentAPI } from "./modules/content";
import { courseAPI } from "./modules/course";
import { generatedSessionAPI } from "./modules/generated-session";
import { processAPI } from "./modules/process";
import { questionAPI } from "./modules/question";
import { tagAPI } from "./modules/tag";
import { taskAPI } from "./modules/task";
import { userAPI } from "./modules/user";
import env from "./config/env";
import { APITags } from "@lms/shared/spec/api_tags";

// using SafeOpenAPIHono doesn't matter here because this is just chaining routers together
const app = new OpenAPIHono();
app.use(logger()).use(cors());

app.route("/auth", authAPI);
app.use("/assignment/*", requireAuth);
app.route("/assignment", assignmentAPI);
app.use("/process/*", requireAuth);
app.route("/process", processAPI);
app.use("/content/*", requireAuth);
app.route("/content", contentAPI);
app.use("/course/*", requireAuth);
app.route("/course", courseAPI);
app.use("/question/*", requireAuth);
app.route("/question", questionAPI);
app.use("/generated-session/*", requireAuth);
app.route("/generated-session", generatedSessionAPI);
app.use("/tag/*", requireAuth);
app.route("/tag", tagAPI);
app.use("/task/*", requireAuth);
app.route("/task", taskAPI);
app.use("/user/*", requireAuth);
app.route("/user", userAPI);

if (env.NODE_ENV === 'development') {
    app.doc31("/openapi.json", { openapi: "3.1.0", info: { title: "LMS API", version: "1.0.0" }, tags: Object.values(APITags) });
    app.get("/docs", Scalar(scalarConfig));
}

export const handler = handle(app);
export default app;
