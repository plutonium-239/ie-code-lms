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

        if (!isProcessRoute(pathname) && pathname !== "/processes") {
            throw navigate("/processes");
        }
    },
} satisfies Hooks;
