import { consoleLoggingIntegration, flush } from "@sentry/bun";
import { sentry } from "@sentry/hono/bun";
import type { Context, Next } from "hono";

import env from "../config/env";

// Lambda can freeze the container before buffered events are sent. Flushing unconditionally would
// block every response on a round trip to Sentry, so only errors are worth waiting for.
// also note that flush(2000) does not wait for 2000ms, that is just the upper limit.
export const flushServerErrors = async (c: Context, next: Next) => {
    await next();
    if (c.error || c.res.status >= 500) await flush(2000);
};

export function sentryMiddleware(app: Parameters<typeof sentry>[0]) {
    return sentry(app, {
        dsn: env.SENTRY_DSN,
        environment: env.NODE_ENV,
        release: env.SENTRY_RELEASE,
        tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE,
        enableLogs: true,
        // logger() in index.ts emits a console.log per request; forwarding those would burn the log quota.
        integrations: [consoleLoggingIntegration({ levels: ["warn", "error"] })],
    });
}
