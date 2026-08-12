import type { Hooks } from "sv-router";

import { getAuth } from "@/stores/auth.svelte";
import { getProcessByCode, getProcessMap, loadProcessMap } from "@/stores/process.svelte";
import { navigate } from "@/stores/router";

export default {
    async beforeLoad({ pathname }) {
        // Root beforeLoad guarantees auth is bootstrapped; load the process map before gating.
        await loadProcessMap();

        const match = pathname.match(/^\/manage\/process\/([^/]+)/);
        const processCode = match?.[1] ?? "";
        const process = getProcessByCode(processCode);
        if (!process) throw navigate("/processes");

        const role = getAuth().roles[process.id];
        if (role !== "Admin" && role !== "Trainer") {
            throw navigate("/process/:processCode/dashboard", { params: { processCode } });
        }
    },

    afterLoad() {
        // Map is loaded in beforeLoad; nothing to do here. Kept for symmetry with the trainee hooks.
    },
} satisfies Hooks;
