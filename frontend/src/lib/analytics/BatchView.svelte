<script lang="ts">
    import type {
        getBatchAttemptsSpec,
        getBatchBottlenecksSpec,
        getBatchSummarySpec,
    } from "@lms/shared/spec/analytics.spec";
    import type { UserScopedToProcessSchema } from "@lms/shared/spec/user.spec";
    import { Activity, AlertTriangle, BookOpen, TrendingUp, Users } from "@lucide/svelte";
    import { Arc, Chart, Layer } from "layerchart";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { p } from "@/stores/router";

    import AttemptsTable from "./AttemptsTable.svelte";

    type Summary = z.infer<(typeof getBatchSummarySpec)["responses"]["200"]["content"]["application/json"]["schema"]>;
    type Bottleneck = z.infer<
        (typeof getBatchBottlenecksSpec)["responses"]["200"]["content"]["application/json"]["schema"]
    >[number];
    type AttemptsResponse = z.infer<
        (typeof getBatchAttemptsSpec)["responses"]["200"]["content"]["application/json"]["schema"]
    >;
    type Trainee = z.infer<typeof UserScopedToProcessSchema>;

    type Props = { batchId: string; processId: string; processCode: string };

    let { batchId, processId, processCode }: Props = $props();

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    let summary = $state<Summary | null>(null);
    let bottlenecks = $state<Bottleneck[]>([]);
    let attemptsData = $state<AttemptsResponse | null>(null);
    let trainees = $state<Trainee[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);

    // Attempts pagination
    let attemptsPage = $state(1);
    const attemptsLimit = 20;

    $effect(() => {
        void fetchSummary();
        void fetchBottlenecks();
        void fetchTrainees();
    });

    // Fetch attempts whenever page changes
    $effect(() => {
        attemptsPage;
        void fetchAttempts();
    });

    async function fetchSummary() {
        const res = await client.analytics.batch.summary.$get({ param: { batch_id: batchId } });
        if (res.status === 200) summary = res.data;
    }

    async function fetchBottlenecks() {
        const res = await client.analytics.batch.bottlenecks.$get({ param: { batch_id: batchId } });
        if (res.status === 200) bottlenecks = res.data;
    }

    async function fetchAttempts() {
        const res = await client.analytics.batch.attempts.$get({
            param: { batch_id: batchId },
            query: { page: attemptsPage, limit: attemptsLimit },
        });
        if (res.status === 200) attemptsData = res.data;
    }

    async function fetchTrainees() {
        const res = await client.user.process.$get({
            param: { process_id: processId },
            query: { batch_id: batchId, role: "Trainee" },
        });
        if (res.status === 200) {
            trainees = res.data as Trainee[];
        } else {
            loading = false;
            loadError = "Failed to load trainees.";
            toast.error({ title: "Failed to load analytics", description: "Please try again." });
        }
    }

    // Mark loading false after all initial fetches resolve
    $effect(() => {
        if (summary && bottlenecks && attemptsData && trainees) loading = false;
    });

    const overallProgressPct = $derived(
        summary
            ? (() => {
                  const { onTrack, behind, ahead } = summary.overallProgress;
                  const total = onTrack + behind + ahead;
                  return total > 0 ? Math.round(((onTrack + ahead) / total) * 100) : 0;
              })()
            : 0,
    );

    const avgScore = $derived(
        attemptsData && attemptsData.tasks.length > 0
            ? Math.round(
                  (attemptsData.tasks.reduce((sum, t) => sum + t.avgScore, 0) / attemptsData.tasks.length) * 100,
              ) / 100
            : 0,
    );

    function traineeHref(traineeId: string): string {
        return p("/manage/process/:processCode/analytics/:batchId/:traineeId", {
            params: { processCode, batchId, traineeId },
        });
    }
</script>

{#if loading}
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {#each Array(4) as _}
            <div class="bg-surface-container rounded-md p-6 animate-pulse">
                <div class="h-5 bg-surface-container-high rounded w-1/2 mb-4"></div>
                <div class="h-8 bg-surface-container-high rounded w-1/3"></div>
            </div>
        {/each}
    </div>
{:else if loadError}
    <div class="rounded-md px-5 py-4 text-sm bg-error-container text-on-error-container">{loadError}</div>
{:else if summary}
    <!-- : Summary cards -->
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <!-- Overall progress with Arc gauge -->
        <div class="bg-surface-container rounded-md p-6 flex flex-col items-center">
            <div class="flex items-center gap-2 mb-4 self-start">
                <TrendingUp size={18} class="text-primary" />
                <h3 class="text-sm font-semibold text-fg">Overall Progress</h3>
            </div>
            <div class="flex-1 w-full grid place-items-center py-2">
                <div class="relative w-24 h-24">
                    <Chart width={96} height={96} padding={0}>
                        <Layer center>
                            <Arc
                                value={overallProgressPct}
                                domain={[0, 100]}
                                innerRadius={0.72}
                                track={true}
                                fill="var(--color-primary)"
                            />
                        </Layer>
                    </Chart>
                    <div class="absolute inset-0 grid place-items-center">
                        <span class="text-lg font-bold text-fg">{overallProgressPct}%</span>
                    </div>
                </div>
            </div>
            <div class="flex gap-3 text-xs text-on-surface-variant mt-2">
                <span
                    ><span class="inline-block w-2 h-2 rounded-full bg-primary mr-1"></span>{summary.overallProgress
                        .onTrack} On Track</span
                >
                <span
                    ><span class="inline-block w-2 h-2 rounded-full bg-tertiary mr-1"></span>{summary.overallProgress
                        .ahead} Ahead</span
                >
                <span
                    ><span class="inline-block w-2 h-2 rounded-full bg-error mr-1"></span>{summary.overallProgress
                        .behind} Behind</span
                >
            </div>
        </div>

        <!-- Average quiz score -->
        <div class="bg-surface-container rounded-md p-6 flex flex-col items-center">
            <div class="flex items-center gap-2 mb-4 self-start">
                <Activity size={18} class="text-primary" />
                <h3 class="text-sm font-semibold text-fg">Avg Quiz Score</h3>
            </div>
            <p class="text-4xl font-display font-extrabold text-primary mt-2">{avgScore}</p>
            <p class="text-xs text-on-surface-variant mt-1">across Test-mode tasks</p>
        </div>

        <!-- Active trainees -->
        <div class="bg-surface-container rounded-md p-6 flex flex-col items-center">
            <div class="flex items-center gap-2 mb-4 self-start">
                <Users size={18} class="text-primary" />
                <h3 class="text-sm font-semibold text-fg">Active Trainees</h3>
            </div>
            <p class="text-4xl font-display font-extrabold text-primary mt-2">{summary.activeTrainees}</p>
            <p class="text-xs text-on-surface-variant mt-1">active in last 7 days</p>
        </div>

        <!-- Content engagement -->
        <div class="bg-surface-container rounded-md p-6 flex flex-col items-center">
            <div class="flex items-center gap-2 mb-4 self-start">
                <BookOpen size={18} class="text-primary" />
                <h3 class="text-sm font-semibold text-fg">Content Engagement</h3>
            </div>
            <p class="text-4xl font-display font-extrabold text-primary mt-2">{summary.contentEngagement}%</p>
            <p class="text-xs text-on-surface-variant mt-1">average completion</p>
        </div>
    </div>

    <!-- : Bottlenecks table -->
    <div class="bg-surface-container rounded-md p-6 mb-8">
        <div class="flex items-center gap-2 mb-4">
            <AlertTriangle size={18} class="text-primary" />
            <h3 class="text-sm font-semibold text-fg">Module Bottlenecks</h3>
        </div>
        {#if bottlenecks.length > 0}
            <div class="overflow-x-auto">
                <table class="w-full text-sm">
                    <thead>
                        <tr class="text-left text-xs text-on-surface-variant border-b border-outline-variant">
                            <th class="pb-3 font-medium">Module / Content</th>
                            <th class="pb-3 font-medium text-right">Avg Time (days)</th>
                            <th class="pb-3 font-medium text-right">Avg Score</th>
                            <th class="pb-3 font-medium text-right">Failure Rate</th>
                        </tr>
                    </thead>
                    <tbody>
                        {#each bottlenecks as b (b.name)}
                            <tr class="border-b border-outline-variant last:border-0">
                                <td class="py-3 text-fg">{b.name}</td>
                                <td class="py-3 text-right font-mono text-fg">{b.avgTime}</td>
                                <td class="py-3 text-right font-mono text-fg">{b.avgScore}</td>
                                <td
                                    class="py-3 text-right font-mono {b.failureRate > 30
                                        ? 'text-error font-semibold'
                                        : 'text-fg'}">{b.failureRate}%</td
                                >
                            </tr>
                        {/each}
                    </tbody>
                </table>
            </div>
        {:else}
            <p class="text-sm text-on-surface-variant">No bottleneck data yet.</p>
        {/if}
    </div>

    <!-- : Attempts table (paginated) -->
    {#if attemptsData}
        <div class="bg-surface-container rounded-md p-6 mb-8">
            <div class="flex items-center gap-2 mb-4">
                <Activity size={18} class="text-primary" />
                <h3 class="text-sm font-semibold text-fg">Attempt History ({attemptsData.total})</h3>
            </div>
            <AttemptsTable
                attempts={attemptsData.attempts}
                tasks={attemptsData.tasks}
                showTraineeColumn={true}
                traineeNames={Object.fromEntries(trainees.map(t => [t.id, { name: t.name, empId: t.empId }]))}
            />
            <!-- Pagination -->
            {#if attemptsData.total > attemptsLimit}
                <div class="flex items-center justify-between gap-4 py-4 border-t border-outline-variant mt-4">
                    <p class="text-xs text-on-surface-variant">
                        Showing {(attemptsPage - 1) * attemptsLimit + 1}–{Math.min(
                            attemptsPage * attemptsLimit,
                            attemptsData.total,
                        )} of {attemptsData.total}
                    </p>
                    <div class="flex items-center gap-2">
                        <button
                            type="button"
                            class="inline-flex items-center justify-center w-8 h-8 rounded-xs border border-outline-variant text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-40"
                            disabled={attemptsPage <= 1}
                            onclick={() => attemptsPage--}
                        >
                            ←
                        </button>
                        <span class="text-xs font-semibold text-on-surface min-w-8 text-center">{attemptsPage}</span>
                        <button
                            type="button"
                            class="inline-flex items-center justify-center w-8 h-8 rounded-xs border border-outline-variant text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-40"
                            disabled={attemptsPage * attemptsLimit >= attemptsData.total}
                            onclick={() => attemptsPage++}
                        >
                            →
                        </button>
                    </div>
                </div>
            {/if}
        </div>
    {/if}

    <!-- : Trainee list -->
    <div class="bg-surface-container rounded-md p-6">
        <div class="flex items-center gap-2 mb-4">
            <Users size={18} class="text-primary" />
            <h3 class="text-sm font-semibold text-fg">Trainees ({trainees.length})</h3>
        </div>
        {#if trainees.length > 0}
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {#each trainees as t (t.id)}
                    <a
                        href={traineeHref(t.id)}
                        class="flex items-center gap-3 p-3 rounded-xs bg-surface-container-high hover:bg-surface-container-highest transition-colors no-underline"
                    >
                        <div
                            class="w-9 h-9 bg-primary text-on-primary grid place-items-center font-bold text-sm rounded-md shrink-0"
                        >
                            {t.name
                                .split(" ")
                                .map(p => p[0])
                                .slice(0, 2)
                                .join("")
                                .toUpperCase()}
                        </div>
                        <div class="min-w-0">
                            <p class="text-sm font-semibold text-fg truncate">{t.name}</p>
                            <p class="text-xs text-on-surface-variant truncate">{t.empId}</p>
                        </div>
                    </a>
                {/each}
            </div>
        {:else}
            <p class="text-sm text-on-surface-variant">No trainees enrolled in this batch.</p>
        {/if}
    </div>
{/if}
