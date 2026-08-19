import { OpenAPIHono } from "@hono/zod-openapi";
import { analyticsSpecs } from "@lms/shared/spec/analytics.spec";
import { APITags } from "@lms/shared/spec/api_tags";
import { assetSpecs } from "@lms/shared/spec/asset.spec";
import { assignmentSpecs } from "@lms/shared/spec/assignment.spec";
import { authSpecs } from "@lms/shared/spec/auth.spec";
import { contentSpecs } from "@lms/shared/spec/content.spec";
import { courseSpecs } from "@lms/shared/spec/course.spec";
import { generatedSessionSpecs } from "@lms/shared/spec/generated-session.spec";
import { processSpecs } from "@lms/shared/spec/process.spec";
import { questionSpecs } from "@lms/shared/spec/question.spec";
import { tagSpecs } from "@lms/shared/spec/tag.spec";
import { taskSpecs } from "@lms/shared/spec/task.spec";
import { userSpecs } from "@lms/shared/spec/user.spec";
import { Scalar } from "@scalar/hono-api-reference";
import { handle } from "hono/aws-lambda";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import env from "./config/env";
import scalarConfig from "./config/scalar.config";
import { initSentry } from "./config/sentry.ts";
import { requireAuth } from "./middlewares/auth";
import { sentryTracing } from "./middlewares/sentry.ts";
import { analyticsAPI } from "./modules/analytics";
import { assetAPI } from "./modules/asset";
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

// Before the app is built, so the SDK is live for anything below.
initSentry();

// using SafeOpenAPIHono doesn't matter here because this is just chaining routers together
const app = new OpenAPIHono().basePath("/api");
const allowedOrigins = env.CORS_ORIGINS.split(",").map(s => s.trim());

// sentryTracing FIRST: it opens the span that every later span nests inside,
// so anything registered above it would fall outside the trace.
app.use(sentryTracing).use(logger()).use(
    cors({ origin: origin => (origin && allowedOrigins.includes(origin) ? origin : null), credentials: true }),
);

app.route(authSpecs.prefix, authAPI);
app.use(`${analyticsSpecs.prefix}/*`, requireAuth);
app.route(analyticsSpecs.prefix, analyticsAPI);
app.use(`${assignmentSpecs.prefix}/*`, requireAuth);
app.route(assignmentSpecs.prefix, assignmentAPI);
app.use(`${processSpecs.prefix}/*`, requireAuth);
app.route(processSpecs.prefix, processAPI);
app.use(`${contentSpecs.prefix}/*`, requireAuth);
app.route(contentSpecs.prefix, contentAPI);
app.use(`${courseSpecs.prefix}/*`, requireAuth);
app.route(courseSpecs.prefix, courseAPI);
app.use(`${questionSpecs.prefix}/*`, requireAuth);
app.route(questionSpecs.prefix, questionAPI);
app.use(`${generatedSessionSpecs.prefix}/*`, requireAuth);
app.route(generatedSessionSpecs.prefix, generatedSessionAPI);
app.use(`${tagSpecs.prefix}/*`, requireAuth);
app.route(tagSpecs.prefix, tagAPI);
app.use(`${assetSpecs.prefix}/*`, requireAuth);
app.route(assetSpecs.prefix, assetAPI);
app.use(`${taskSpecs.prefix}/*`, requireAuth);
app.route(taskSpecs.prefix, taskAPI);
app.use(`${userSpecs.prefix}/*`, requireAuth);
app.route(userSpecs.prefix, userAPI);

if (env.NODE_ENV === "development") {
    app.doc31("/openapi.json", {
        openapi: "3.1.0",
        info: { title: "LMS API", version: "1.0.0" },
        tags: Object.values(APITags),
    });
    app.get("/docs", Scalar(scalarConfig));
}

export const handler = handle(app);
export default app;
