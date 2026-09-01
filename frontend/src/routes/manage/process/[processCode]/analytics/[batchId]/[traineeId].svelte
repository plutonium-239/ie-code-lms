<script lang="ts">
    import type { UserScopedToProcessSchema } from "@lms/shared/spec/user.spec";
    import { ArrowLeft } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import TraineeView from "@/lib/analytics/TraineeView.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { route, p } from "@/stores/router";

    type Trainee = z.infer<typeof UserScopedToProcessSchema>;

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const batchId = $derived(route.params.batchId ?? "");
    const traineeId = $derived(route.params.traineeId ?? "");

    let trainee = $state<Trainee | null>(null);

    $effect(() => {
        if (!traineeId || !process.id) return;
        void fetchTrainee();
    });

    async function fetchTrainee() {
        const res = await client.user.process.$get({
            param: { process_id: process.id },
            query: { batch_id: batchId, role: "Trainee" },
        });
        if (res.status === 200) {
            trainee = (res.data as Trainee[]).find(t => t.id === traineeId) ?? null;
        }
    }

    const backHref = $derived(
        p("/manage/process/:processCode/analytics/:batchId", { params: { processCode: process.code, batchId } }),
    );
</script>

<svelte:head>
    <title>{trainee?.name ?? "Trainee"} Analytics — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <a
        href={backHref}
        class="inline-flex items-center gap-1 text-sm text-on-surface-variant hover:text-primary transition-colors mb-6"
    >
        <ArrowLeft size={16} />
        Back to batch
    </a>
    <PageHeader title={trainee?.name ?? "Trainee Analytics"} subtitle={trainee?.empId ?? ""} divider={false} />
    <TraineeView {batchId} {traineeId} traineeName={trainee?.name} traineeEmpId={trainee?.empId} />
</div>
