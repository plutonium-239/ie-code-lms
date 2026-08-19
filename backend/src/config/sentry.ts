import * as Sentry from "@sentry/bun";

import env from "./env.ts";

// ─────────────────────────────────────────────────────────────────────────────
// EVERY span in this codebase is created by hand. That is deliberate, not an
// oversight: Sentry's automatic instrumentation works by hooking the module
// loader and wrapping packages (pg, ioredis, …) as they are imported, and
// `bun build --minify` inlines every dependency into a single file, leaving no
// module loads to hook. Sentry documents this limitation for bundles and Bun
// single-file builds, and pg/ioredis auto-instrumentation is separately broken
// under Bun's ESM loader (getsentry/sentry-javascript#14202).
//
// So the trace tree is assembled from three hand-written pieces:
//   • middlewares/sentry.ts — the http.server span per request, plus trace
//     continuation from the frontend's sentry-trace/baggage headers.
//   • db/client.ts          — a db.query span per Postgres statement.
//   • db/valkey-cache.ts    — cache.get / cache.put / cache.remove spans.
//
// Adding a new backing service means adding its spans there too; nothing will
// appear automatically.
// ─────────────────────────────────────────────────────────────────────────────

// The rest of the backend imports these from HERE, never from "@sentry/bun"
// directly. AGENTS.md requires the runtime stay swappable, and a Bun-specific
// package spread across db/ and middlewares/ would make swapping it a
// multi-file edit through generic application code. Confined this way, moving
// to @sentry/node (or off Sentry entirely) is a change to this one file.
export { captureException, captureMessage, continueTrace, flush, startSpan } from "@sentry/bun";

export function initSentry(): void {
    // No DSN: local dev and any environment without Sentry configured. Every
    // Sentry.* call below degrades to a no-op, so the instrumentation scattered
    // through the codebase costs nothing and needs no extra guards.
    if (!env.SENTRY_DSN) return;

    Sentry.init({
        dsn: env.SENTRY_DSN,
        environment: env.NODE_ENV,
        // Structured logs, searchable in Sentry's Logs view and attached to the
        // trace that produced them.
        enableLogs: true,
        integrations: [
            // console.warn/error become Sentry logs without rewriting a single
            // call site — e.g. the pool's idle-client handler in db/client.ts.
            //
            // `log`/`info`/`debug` are deliberately EXCLUDED. Hono's logger()
            // emits a console.log per request, so including them meant every
            // request left something in the buffer, which in turn meant the
            // flush in middlewares/sentry.ts could never be skipped. Narrowing
            // this is what makes the happy path free — and it stops routine
            // request logs burning the log quota.
            Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] }),
        ],
        // Sampling is a cost control: traces are billed per span, and a free
        // plan is exhausted quickly at 100%. Full sampling while developing,
        // a tenth in production, both overridable per environment.
        tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE ?? (env.NODE_ENV === "production" ? 0.1 : 1),
        // Ties an event to the image that produced it. The deploy workflow
        // tags every image with the commit SHA, so this is the same value.
        release: env.SENTRY_RELEASE,
        // The bundle is minified, so stack frames are meaningless without the
        // source map uploaded for this release — see docs/DEPLOYMENT.md.
        sendDefaultPii: false,
    });
}

// Whether initSentry() actually started the SDK. Used to skip work entirely
// (rather than build spans that are immediately discarded) on the hot path.
export function isSentryEnabled(): boolean {
    return Boolean(env.SENTRY_DSN);
}
