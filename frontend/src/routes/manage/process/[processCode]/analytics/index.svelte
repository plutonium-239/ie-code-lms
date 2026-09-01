<script lang="ts">
    import type { BatchSpec } from "@lms/shared/spec/process.spec";
    import { Users } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { p } from "@/stores/router";

    type Batch = z.infer<typeof BatchSpec>;

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    let batches = $state<Batch[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);

    $effect(() => {
        void fetchBatches();
    });

    async function fetchBatches() {
        loading = true;
        try {
            const res = await client.process.batch.$get({ param: { process_id: process.id } });
            if (res.status === 200) batches = res.data as Batch[];
        } catch {
            loadError = "Failed to load batches.";
        } finally {
            loading = false;
        }
    }

    function batchHref(batchId: string): string {
        return p("/manage/process/:processCode/analytics/:batchId", { params: { processCode: process.code, batchId } });
    }
</script>

<svelte:head>
    <title>Analytics — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <PageHeader title="Analytics" subtitle="Select a batch to view its analytics dashboard." divider={false} />

    {#if loading}
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {#each Array(3) as _}
                <div class="bg-surface-container rounded-md p-6 animate-pulse h-32"></div>
            {/each}
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm bg-error-container text-on-error-container">{loadError}</div>
    {:else if batches.length > 0}
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {#each batches as b (b.id)}
                <a
                    href={batchHref(b.id)}
                    class="bg-surface-container rounded-md p-6 hover:bg-surface-container-high transition-colors no-underline group"
                >
                    <h3
                        class="text-base font-display font-semibold text-fg mb-2 group-hover:text-primary transition-colors"
                    >
                        {b.name}
                    </h3>
                    <div class="flex items-center gap-4 text-sm text-on-surface-variant">
                        <span class="flex items-center gap-1">
                            <Users size={14} />
                            {b.userCount} trainees
                        </span>
                        {#if b.startDate}
                            <span>{new Date(b.startDate).toLocaleDateString()}</span>
                        {/if}
                    </div>
                </a>
            {/each}
        </div>
    {:else}
        <p class="text-sm text-on-surface-variant">No batches in this process yet. Create a batch to view analytics.</p>
    {/if}
</div>
