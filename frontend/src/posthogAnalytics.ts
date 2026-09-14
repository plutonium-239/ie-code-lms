import type posthog from "posthog-js";
import type { Properties } from "posthog-js";

// The PostHog project API key is baked in at build time by the deploy
// workflow: each GitHub environment (dev / prod) carries its own key, so the
// two deployments report into separate PostHog projects and dev traffic never
// pollutes prod analytics. When the key is unset (local dev, or an environment
// without analytics) the library is never imported and every helper below is a no-op.
const key = import.meta.env.VITE_POSTHOG_KEY;

// posthog-js is ~230 KB, so it is loaded on demand: only when a key exists,
// and off the critical path (the app renders while it downloads).
let posthogReady: Promise<typeof posthog> | undefined;

export function initPosthog(): void {
    if (!key) return;
    posthogReady = import("posthog-js").then(({ default: posthog }) => {
        posthog.init(key, {
            // US cloud unless the environment says otherwise (EU: https://eu.i.posthog.com).
            api_host: import.meta.env.VITE_POSTHOG_HOST || "https://us.i.posthog.com",
            // PostHog's dated defaults bundle: pageviews fire on history changes
            // (sv-router navigations), pageleave on exit — without this, a SPA
            // records only the first pageview per hard load.
            defaults: "2025-05-24",
            // Person profiles only for identified users; anonymous events stay in
            // the cheaper anonymous tier until identifyUser() runs after login.
            person_profiles: "identified_only",
            // Report JS exceptions here. Explicit, so it does not depend on a toggle in the PostHog UI.
            capture_exceptions: true,
            session_recording: {
                // An LMS shows and collects personal data; masking every input
                // keeps session replays useful without recording what people type.
                maskAllInputs: true,
            },
        });
        return posthog;
    });
}

// Resolves once init completes (or immediately to undefined when analytics is disabled).
function whenReady(): Promise<typeof posthog | undefined> {
    return posthogReady ?? Promise.resolve(undefined);
}

// Call once after a successful login so events and session replays attach to
// the real user instead of an anonymous id.
export function identifyUser(id: string, props?: Properties): Promise<void> {
    return whenReady().then(posthog => posthog?.identify(id, props));
}

// Call on logout — clears the identified user and starts a fresh anonymous
// session, so the next login on a shared machine is not mis-attributed.
export function resetAnalytics(): Promise<void> {
    return whenReady().then(posthog => posthog?.reset());
}
