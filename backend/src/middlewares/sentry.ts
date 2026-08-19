import { createMiddleware } from "hono/factory";

import {
    captureException,
    captureMessage,
    continueTrace,
    flush,
    isSentryEnabled,
    startSpan,
} from "../config/sentry.ts";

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

    try {
        await continueTrace({ sentryTrace, baggage }, () =>
            startSpan(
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
                        // Reached only when Hono re-throws instead of handling:
                        // it converts a thrown Error into a 500 (see c.error
                        // below), but a thrown non-Error propagates untouched.
                        captureException(err);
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

                        // Hono's dispatcher catches a throwing handler, hands it to
                        // its error handler and stores the resulting 500 BEFORE
                        // next() returns — so the catch above never sees it and an
                        // exception would otherwise be reported as a bare string
                        // with no type, stack, or cause. c.error is where Hono
                        // stashes the original, which is what makes an Issue
                        // debuggable. Verified against hono 4.13.
                        //
                        // The message fallback is for a handler that RETURNS 500
                        // without throwing: real failure, but no exception exists.
                        //
                        // 4xx stays excluded either way — client mistakes (bad
                        // input, expired token) would bury the real faults.
                        if (c.error) {
                            captureException(c.error);
                        } else {
                            captureMessage(
                                `${c.req.method} ${c.req.routePath ?? new URL(c.req.url).pathname} responded ${c.res.status}`,
                                "error",
                            );
                        }
                    }
                },
            ),
        );
    } finally {
        // try/finally, NOT a plain statement after the await: the catch above
        // rethrows, and a rethrow propagates straight out of startSpan and
        // continueTrace — so a trailing `if (hasError) flush()` would be
        // SKIPPED for exactly the case it exists to protect. The error would
        // sit in the buffer while Lambda freezes, which is the failure this
        // flush exists to prevent.
        //
        // Flushing blocks the response until Sentry's HTTP POST completes — a
        // measured 100-400ms round trip from ap-south-1. Doing that on EVERY
        // request (which an unconditional flush does, because the console
        // integration means something is always buffered) is the most
        // expensive thing this middleware could do.
        //
        // So it is conditional. On the happy path nothing is flushed: Lambda
        // freezes with data still buffered and it goes out when the next
        // invocation thaws the container. Traces and logs can afford that
        // delay, and a container reaped while idle loses only telemetry.
        //
        // Errors cannot afford it — an alert that never arrives is worse than
        // a slow response — so those still flush, on every exit path.
        if (hasError) await flush(1000);
    }
});
