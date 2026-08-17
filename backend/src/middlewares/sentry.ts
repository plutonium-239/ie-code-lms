import * as Sentry from "@sentry/bun";
import { createMiddleware } from "hono/factory";

import { isSentryEnabled } from "../config/sentry";

// The root of every trace. Wraps the whole handler chain in one http.server
// span, so the db.query and cache.* spans created further down nest inside it
// and the Sentry waterfall shows where a slow request actually spent its time.
export const sentryTracing = createMiddleware(async (c, next) => {
    if (!isSentryEnabled()) return next();

    // If the browser SDK is installed on the frontend it sends these two
    // headers; continuing from them stitches the frontend and backend halves
    // into ONE trace instead of two unrelated ones. Absent (e.g. curl, or no
    // frontend SDK yet) a fresh trace is started instead.
    const sentryTrace = c.req.header("sentry-trace");
    const baggage = c.req.header("baggage");

    await Sentry.continueTrace({ sentryTrace, baggage }, () =>
        Sentry.startSpan(
            {
                op: "http.server",
                // Renamed to the matched route pattern below; the raw pathname
                // is only the placeholder until routing has happened.
                name: `${c.req.method} ${new URL(c.req.url).pathname}`,
                attributes: { "http.request.method": c.req.method, "url.full": c.req.url },
            },
            async span => {
                try {
                    await next();
                } catch (err) {
                    // Hono's onError would swallow this before Sentry saw it.
                    Sentry.captureException(err);
                    throw err;
                }

                // routePath is the PATTERN ("/user/:id"), known only after the
                // router has matched. Using it keeps every request to that
                // route in one group; the raw pathname would create a separate
                // entry per id and make the data useless.
                const route = c.req.routePath;
                if (route && !route.includes("*")) span.updateName(`${c.req.method} ${route}`);

                span.setAttribute("http.response.status_code", c.res.status);
                // A handled 4xx/5xx never throws, so it would otherwise be
                // recorded as a successful span.
                if (c.res.status >= 500) {
                    span.setStatus({ code: 2, message: "internal_error" });
                    // A handler that RETURNS a 500 rather than throwing never
                    // reaches the catch above, so the failure would never show
                    // up in Issues. 4xx is deliberately excluded: those are
                    // client mistakes (bad input, expired token), and alerting
                    // on them would bury the real faults.
                    Sentry.captureMessage(
                        `${c.req.method} ${c.req.routePath ?? new URL(c.req.url).pathname} responded ${c.res.status}`,
                        "error",
                    );
                }
            },
        ),
    );

    // Lambda FREEZES the execution environment the moment the response is
    // returned, so anything still sitting in Sentry's buffer is not sent until
    // the next invocation thaws it — or is lost if the container is reaped.
    // Flushing here costs a little latency and is the price of reliable data.
    // The timeout bounds that cost: a slow Sentry never becomes a slow API.
    await Sentry.flush(2000);
});
