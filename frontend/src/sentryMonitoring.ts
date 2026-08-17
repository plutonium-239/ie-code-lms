import * as Sentry from "@sentry/svelte";

// Absent DSN = monitoring disabled: local dev, and any environment where the
// secret was never set. Every helper below then no-ops, so nothing here needs
// guarding at the call site.
//
// `||` not `??`: an unset GitHub Actions secret arrives as an EMPTY STRING
// rather than undefined — the same trap that sent PostHog's traffic to our own
// CloudFront domain. See posthogAnalytics.ts.
const dsn = import.meta.env.VITE_SENTRY_DSN || undefined;

export function initSentry(): void {
    if (!dsn) return;

    Sentry.init({
        dsn,
        environment: import.meta.env.MODE,
        // Unhandled exceptions and unhandled promise rejections are captured by
        // the SDK's global handlers automatically — no try/catch needed anywhere
        // in the app for an error to be reported.
        integrations: [
            Sentry.browserTracingIntegration(),
            // Mirrors the backend: console.* becomes a searchable Sentry log.
            Sentry.consoleLoggingIntegration({ levels: ["log", "info", "warn", "error"] }),
        ],
        enableLogs: true,
        tracesSampleRate: 1,
        // THE line that joins frontend and backend into ONE trace: the browser
        // only attaches sentry-trace/baggage headers to requests whose URL
        // matches. Same-origin "/api" calls plus the Lambda Function URL cover
        // both the current setup and the CloudFront /api/* one.
        tracePropagationTargets: [/^\//, /lambda-url\.[a-z0-9-]+\.on\.aws/],
    });
}

// Attach the logged-in user to every subsequent event, so an error report says
// WHO hit it instead of just what broke. Mirror of PostHog's identifyUser.
export function identifySentryUser(id: string, email?: string): void {
    if (!dsn) return;
    Sentry.setUser({ id, email });
}

export function clearSentryUser(): void {
    if (!dsn) return;
    Sentry.setUser(null);
}

// Failed API calls are NOT exceptions — call.ts returns { status, data } for
// every response — so nothing would report them. This is called from the API
// client so a 5xx from the backend surfaces as a frontend issue too, carrying
// the route that failed.
export function reportApiFailure(method: string, url: string, status: number): void {
    if (!dsn) return;
    Sentry.captureMessage(`API ${method} ${url} failed with ${status}`, "error");
}
