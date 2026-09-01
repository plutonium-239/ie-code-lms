<script lang="ts">
    import type { Snippet } from "svelte";

    import Sidebar from "@/lib/components/Sidebar.svelte";
    import { setProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { getProcessByCode, getProcessMap } from "@/stores/process.svelte";
    import { route } from "@/stores/router";

    let { children }: { children: Snippet } = $props();

    const processCode = $derived(route.params.processCode ?? "");
    const map = getProcessMap();
    // Current process resolved from the route param, then published to children via process context
    const process = $derived(getProcessByCode(processCode));

    setProcessContext({ process: () => process ?? null });
</script>

<!-- : Layout for manage views -->

<div class="flex min-h-screen overflow-clip">
    <Sidebar variant="manage" />
    <main class="flex-1 h-screen overflow-y-auto">
        {#if map.loading && !process}
            <div class="min-h-screen grid place-items-center px-8">
                <p class="text-sm text-on-surface-variant">Loading process…</p>
            </div>
        {:else if !process}
            <div class="min-h-screen grid place-items-center px-8">
                <div class="text-center">
                    <p class="text-base font-semibold text-fg mb-1">Process not found</p>
                    <p class="text-sm text-on-surface-variant">
                        {map.error ?? "The requested process does not exist or you do not have access to it."}
                    </p>
                </div>
            </div>
        {:else}
            {@render children()}
        {/if}
    </main>
</div>
