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

    // Set when this request produced something we cannot afford to lose. Only
    // then is the response held open to flush — see the note at the bottom.
    let hasError = false;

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
                    hasError = true;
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
                    hasError = true;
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

    // Flushing blocks the response until Sentry's HTTP POST completes — a
    // measured 100-400ms round trip from ap-south-1. Doing that on EVERY request
    // (which an unconditional flush does, because the console integration means
    // there is always something buffered) is the single most expensive thing
    // this middleware could do.
    //
    // So it is now conditional. On the happy path nothing is flushed: Lambda
    // freezes with data still buffered, and it goes out when the next
    // invocation thaws the container. Traces and logs can afford that delay,
    // and a container reaped while idle loses only telemetry.
    //
    // Errors cannot afford it — an alert that never arrives is worse than a
    // slow response — so those still flush, with a tighter budget than before.
    if (hasError) await Sentry.flush(1000);
});
