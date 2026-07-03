import { OpenAPIHono } from "@hono/zod-openapi";
import { swaggerUI } from "@hono/swagger-ui";
import { handle } from "hono/aws-lambda";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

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

app.doc31("/openapi.json", {
    openapi: "3.1.0",
    info: {
        title: "LMS API",
        version: "1.0.0",
    },
});

app.get("/docs", swaggerUI({ url: "/openapi.json" }));

export const handler = handle(app);
export default app;
