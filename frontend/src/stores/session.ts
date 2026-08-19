import { client } from "@/api/api-client";
import { resetAnalytics } from "@/posthogAnalytics";
import { clearSentryUser } from "@/sentryMonitoring";
import { clearSession } from "@/stores/auth.svelte";
import { clearProcessMap } from "@/stores/process.svelte";
import { navigate } from "@/stores/router";

/**
 * Central sign-out flow: invalidate the server session, clear local auth + process map state, then return to the login
 * page. Call this from any sign-out affordance instead of duplicating the steps at each call site.
 */
export async function signOut(): Promise<void> {
    try {
        await client.auth.logout.$post({});
    } catch {
        // Even if the server call fails, clear local state so the UI is consistent.
    }
    clearSession();
    clearProcessMap();
    resetAnalytics();
    // Without this the next person to use a shared machine inherits the
    // previous user's identity on every error report.
    clearSentryUser();
    await navigate("/");
}
