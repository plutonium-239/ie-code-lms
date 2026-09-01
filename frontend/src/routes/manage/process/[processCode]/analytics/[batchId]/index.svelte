<script lang="ts">
    import BatchView from "@/lib/analytics/BatchView.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { route } from "@/stores/router";

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const batchId = $derived(route.params.batchId ?? "");
</script>

<svelte:head>
    <title>Batch Analytics — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <PageHeader
        title="Batch Analytics"
        subtitle="Performance, bottlenecks, and attempt history for this batch."
        divider={false}
    />
    <BatchView {batchId} processId={process.id} processCode={process.code} />
</div>
