import type { Hooks } from "sv-router";

import { client } from "@/api/api-client";
import { bootstrap, getAuth, setSession, type Permission } from "@/stores/auth.svelte";
import { navigate } from "@/stores/router";

function isProcessRoute(path: string): boolean {
    return /^\/(manage\/)?process\/[^/]+/.test(path);
}

export default {
    async beforeLoad({ pathname }) {
        const auth = getAuth();

        if (!auth.bootstrapped) {
            await bootstrap(async () => {
                try {
                    const res = await client.user.me.$get({});
                    if (res.status === 200) {
                        const me = res.data as {
                            id: string;
                            name: string;
                            email: string | null;
                            empId: string;
                            permissions?: Permission[];
                        };
                        setSession(me, auth.roles);
                    }
                } catch {
                    // No valid session — leave auth.user null.
                }
            });
        }

        if (!auth.user) {
            if (pathname !== "/") throw navigate("/");
            return;
        }

        // Force users with a temp password to set a new one before anything else
        if (auth.isTempPassword && pathname !== "/set-password") {
            throw navigate("/set-password");
        }

        // Block access to the set-password page once the password has been changed
        if (!auth.isTempPassword && pathname === "/set-password") {
            throw navigate("/processes");
        }

        if (!isProcessRoute(pathname) && pathname !== "/processes" && pathname !== "/set-password") {
            throw navigate("/processes");
        }
    },
} satisfies Hooks;
