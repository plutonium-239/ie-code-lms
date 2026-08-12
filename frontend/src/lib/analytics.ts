import posthog from "posthog-js";

// The PostHog project API key is baked in at build time by the deploy
// workflow, the same way VITE_API_URL is: each GitHub environment (dev /
// prod) carries its own key, so the two deployments report into separate
// PostHog projects and dev traffic never pollutes prod analytics. When the
// key is unset (local dev, or an environment without analytics) nothing is
// initialised and every helper below is a no-op.
const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;

export function initAnalytics(): void {
    if (!key) return;
    posthog.init(key, {
        // US cloud unless the environment says otherwise (EU: https://eu.i.posthog.com).
        api_host: (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? "https://us.i.posthog.com",
        // PostHog's dated defaults bundle: pageviews fire on history changes
        // (sv-router navigations), pageleave on exit — without this, a SPA
        // records only the first pageview per hard load.
        defaults: "2025-05-24",
        // Person profiles only for identified users; anonymous events stay in
        // the cheaper anonymous tier until identifyUser() runs after login.
        person_profiles: "identified_only",
        session_recording: {
            // An LMS shows and collects personal data; masking every input
            // keeps session replays useful without recording what people type.
            maskAllInputs: true,
        },
    });
}

// Call once after a successful login so events and session replays attach to
// the real user instead of an anonymous id.
export function identifyUser(id: string, props?: Record<string, unknown>): void {
    if (!key) return;
    posthog.identify(id, props);
}

// Call on logout — clears the identified user and starts a fresh anonymous
// session, so the next login on a shared machine is not mis-attributed.
export function resetAnalytics(): void {
    if (!key) return;
    posthog.reset();
}
