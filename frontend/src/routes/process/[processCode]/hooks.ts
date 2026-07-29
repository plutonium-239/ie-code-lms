import type { Hooks } from "sv-router";

import { getProcessMap, loadProcessMap } from "@/stores/process.svelte";

export default {
    afterLoad() {
        // The root beforeLoad guarantees auth is bootstrapped before any afterLoad runs,
        // and redirects unauthenticated users away from process routes, so auth.user is set here.
        const map = getProcessMap();
        if (!map.loaded && !map.loading) {
            void loadProcessMap();
        }
    },
} satisfies Hooks;
