<script lang="ts">
    import type {
        getBatchAttemptsSpec,
        getTraineeAttemptsTimelineSpec,
        getTraineeOverviewSpec,
    } from "@lms/shared/spec/analytics.spec";
    import { Activity, AlertCircle, CheckCircle2 } from "@lucide/svelte";
    import { curveLinearClosed } from "d3-shape";
    import { Arc, AreaChart, BarChart, Chart, Layer, LineChart, Text, defaultChartPadding } from "layerchart";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import { toast } from "@/lib/toast/toast.svelte";

    import AttemptsTable from "./AttemptsTable.svelte";

    type Overview = z.infer<
        (typeof getTraineeOverviewSpec)["responses"]["200"]["content"]["application/json"]["schema"]
    >;
    type AttemptsResponse = z.infer<
        (typeof getTraineeAttemptsTimelineSpec)["responses"]["200"]["content"]["application/json"]["schema"]
    >;
    type Attempt = AttemptsResponse["attempts"][number];

    type Props = { batchId: string; traineeId: string; traineeName?: string; traineeEmpId?: string };

    let { batchId, traineeId, traineeName = "Unknown", traineeEmpId = "N/A" }: Props = $props();

    let overview = $state<Overview | null>(null);
    let timelineData = $state<AttemptsResponse | null>(null);
    let loading = $state(true);
    let loadError = $state<string | null>(null);

    $effect(() => {
        void fetchData();
    });

    async function fetchData() {
        loading = true;
        loadError = null;
        try {
            const [overviewRes, timelineRes] = await Promise.all([
                client.analytics.trainee.overview.$get({ param: { batch_id: batchId, trainee_id: traineeId } }),
                client.analytics.trainee.attemptsTimeline.$get({ param: { batch_id: batchId, trainee_id: traineeId } }),
            ]);
            if (overviewRes.status === 200) overview = overviewRes.data;
            if (timelineRes.status === 200) timelineData = timelineRes.data;
        } catch {
            loadError = "Failed to load trainee analytics.";
            toast.error({ title: "Failed to load trainee data", description: "Please try again." });
        } finally {
            loading = false;
        }
    }

    // Average score across Test-mode attempts only
    const traineeAvgScore = $derived(
        timelineData
            ? (() => {
                  const testAttempts = timelineData.attempts.filter(a => a.isPractice === false);
                  if (testAttempts.length === 0) return 0;
                  return (
                      Math.round(
                          (testAttempts.reduce((sum, a) => sum + (a.percentageScore ?? 0), 0) / testAttempts.length) *
                              100,
                      ) / 100
                  );
              })()
            : 0,
    );

    // Batch-wide average (from tasks aggregate)
    const batchAvgScore = $derived(
        timelineData && timelineData.tasks.length > 0
            ? Math.round(
                  (timelineData.tasks.reduce((sum, t) => sum + t.avgScore, 0) / timelineData.tasks.length) * 100,
              ) / 100
            : 0,
    );

    const isOnTrack = $derived(overview?.status === "On Track");

    // Tag performance per mode for the radar chart — test vs practice average scores, weighted by frequency
    const tagPerformanceData = $derived.by(() => {
        if (!timelineData) return [];
        const tagStats: Record<string, { testScores: number[]; practiceScores: number[] }> = {};
        for (const a of timelineData.attempts) {
            for (const tag of a.tags) {
                if (!tagStats[tag]) tagStats[tag] = { testScores: [], practiceScores: [] };
                (a.isPractice ? tagStats[tag].practiceScores : tagStats[tag].testScores).push(a.percentageScore ?? 0);
            }
        }
        return Object.entries(tagStats)
            .map(([tag, stats]) => ({
                tag: tag.length > 15 ? tag.slice(0, 12) + "…" : tag,
                test: Math.round(stats.testScores.reduce((s, v) => s + v, 0) / stats.testScores.length),
                practice:
                    Math.round(stats.practiceScores.reduce((s, v) => s + v, 0) / stats.practiceScores.length) || 0,
                frequency: stats.testScores.length + stats.practiceScores.length,
            }))
            .sort((a, b) => b.frequency - a.frequency)
            .slice(0, 10);
    });

    // Test vs Practice attempt counts per task — for grouped BarChart
    const taskAttemptData = $derived.by(() => {
        if (!timelineData) return [];
        const grouped: Record<string, { title: string; testAttempts: number; practiceAttempts: number }> = {};
        for (const a of timelineData.attempts) {
            if (!grouped[a.taskId]) {
                const title = a.title.length > 15 ? a.title.slice(0, 12) + "…" : a.title;
                grouped[a.taskId] = { title, testAttempts: 0, practiceAttempts: 0 };
            }
            if (a.isPractice === true) grouped[a.taskId].practiceAttempts += a.attemptNumber;
            else grouped[a.taskId].testAttempts += a.attemptNumber;
        }
        return Object.values(grouped);
    });

    // Score trend data for AreaChart — chronological
    const scoreTrendData = $derived.by(() => {
        if (!timelineData) return [];
        return [...timelineData.attempts]
            .map((a, i) => ({
                index: i,
                score: a.percentageScore ?? 0,
                title: a.title,
                date: a.completedAt ?? a.updatedAt,
            }))
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    });

    // Lowest/highest scoring
    const lowestQuiz = $derived(
        timelineData && timelineData.attempts.length > 0
            ? timelineData.attempts.reduce((min, a) =>
                  (a.percentageScore ?? 0) < (min.percentageScore ?? 0) ? a : min,
              )
            : null,
    );
    const highestQuiz = $derived(
        timelineData && timelineData.attempts.length > 0
            ? timelineData.attempts.reduce((max, a) =>
                  (a.percentageScore ?? 0) >= (max.percentageScore ?? 0) ? a : max,
              )
            : null,
    );
</script>

{#if loading}
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {#each Array(3) as _}
            <div class="bg-surface-container rounded-md p-6 animate-pulse h-64"></div>
        {/each}
    </div>
{:else if loadError}
    <div class="rounded-md px-5 py-4 text-sm bg-error-container text-on-error-container">{loadError}</div>
{:else if overview && timelineData}
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start mb-8">
        <!-- : Overview card -->
        <div
            class="bg-surface-container rounded-md p-6 h-full {isOnTrack
                ? 'border-primary/20'
                : 'border-error/20'} border"
        >
            <h3 class="text-sm font-semibold text-on-surface-variant mb-4">Overview</h3>
            <!-- lg should be synced with grid-cols above -->
            <div class="flex lg:flex-col items-center gap-4">
                <!-- Trainee identity -->
                <div class="flex items-center gap-3">
                    <div
                        class="w-12 h-12 bg-primary text-on-primary grid place-items-center font-bold text-base rounded-md shrink-0"
                    >
                        {traineeName
                            .split(" ")
                            .map(p => p[0])
                            .slice(0, 2)
                            .join("")
                            .toUpperCase()}
                    </div>
                    <div>
                        <p class="text-base font-bold text-fg leading-tight">{traineeName}</p>
                        <p class="text-xs text-on-surface-variant">{traineeEmpId}</p>
                    </div>
                </div>

                <!-- Completion gauge -->
                <div class="relative w-24 h-24">
                    <Chart width={96} height={96} padding={0}>
                        <Layer center>
                            <Arc
                                value={overview.completionPercentage}
                                domain={[0, 100]}
                                innerRadius={0.72}
                                track={true}
                                fill={isOnTrack ? "var(--color-primary)" : "var(--color-error)"}
                            >
                                {#snippet children({ value })}
                                    <Text
                                        value={value + "%"}
                                        textAnchor="middle"
                                        verticalAnchor="middle"
                                        class="text-lg font-bold text-fg"
                                    />
                                {/snippet}
                            </Arc>
                        </Layer>
                    </Chart>
                </div>
                <div class="text-center">
                    <p class="text-xs text-on-surface-variant">Overall Completion</p>
                    <p
                        class="text-sm font-semibold flex items-center justify-center gap-1 mt-1 {isOnTrack
                            ? 'text-primary'
                            : 'text-error'}"
                    >
                        {#if isOnTrack}<CheckCircle2 size={14} />{:else}<AlertCircle size={14} />{/if}
                        {overview.status}
                    </p>
                </div>

                <!-- Avg score gauge -->
                <div class="relative w-24 h-24">
                    <Chart width={96} height={96} padding={0}>
                        <Layer center>
                            <Arc
                                value={traineeAvgScore}
                                domain={[0, 100]}
                                innerRadius={0.72}
                                track={true}
                                cornerRadius={2}
                                fill={traineeAvgScore >= 75 ? "var(--color-primary)" : "var(--color-error)"}
                            >
                                {#snippet children({ value })}
                                    <Text
                                        value={value + "%"}
                                        textAnchor="middle"
                                        verticalAnchor="middle"
                                        class="text-lg font-bold text-fg"
                                    />
                                {/snippet}
                            </Arc>
                        </Layer>
                    </Chart>
                </div>
                <div class="text-center">
                    <p class="text-xs text-on-surface-variant">Avg Score (Test mode)</p>
                    {#if batchAvgScore > 0}
                        <p
                            class="text-xs font-semibold mt-1 {traineeAvgScore > batchAvgScore + 5
                                ? 'text-primary'
                                : traineeAvgScore < batchAvgScore - 5
                                  ? 'text-error'
                                  : 'text-on-surface-variant'}"
                        >
                            {traineeAvgScore > batchAvgScore + 5
                                ? "Above"
                                : traineeAvgScore < batchAvgScore - 5
                                  ? "Below"
                                  : "Near"} batch avg ({batchAvgScore})
                        </p>
                    {/if}
                </div>
            </div>
        </div>

        <!-- : Tag performance radial BarChart -->
        <div class="bg-surface-container rounded-md p-6 lg:col-span-2 h-full">
            <h3 class="text-sm font-semibold text-fg mb-1">Topic Performance Map</h3>
            <p class="text-xs text-on-surface-variant mb-3">Weighted scores across skill tags</p>

            <!-- Lowest / highest scoring pills -->
            {#if lowestQuiz && highestQuiz}
                <div class="flex gap-3 mb-4">
                    <div class="flex-1 rounded-xs border border-error/20 bg-error/5 px-4 py-2 text-sm">
                        <p class="text-xs font-medium text-error/80">Lowest Scoring</p>
                        <p class="text-error font-semibold text-xs truncate">
                            {lowestQuiz.title} — {lowestQuiz.percentageScore ?? 0}
                        </p>
                    </div>
                    <div class="flex-1 rounded-xs border border-primary/20 bg-primary/5 px-4 py-2 text-sm">
                        <p class="text-xs font-medium text-primary/80">Highest Scoring</p>
                        <p class="text-primary font-semibold text-xs truncate">
                            {highestQuiz.title} — {highestQuiz.percentageScore ?? 0}
                        </p>
                    </div>
                </div>
            {/if}

            {#if tagPerformanceData.length > 0}
                <div class="h-72 w-full">
                    <LineChart
                        data={tagPerformanceData}
                        x="tag"
                        radial
                        yDomain={[0, 100]}
                        legend
                        series={[
                            {
                                key: "test",
                                label: "Test",
                                color: "var(--color-primary)",
                                props: { class: "fill-primary/30" },
                            },
                            {
                                key: "practice",
                                label: "Practice",
                                color: "var(--color-tertiary)",
                                props: { class: "fill-tertiary/30" },
                            },
                        ]}
                        props={{
                            spline: { curve: curveLinearClosed },
                            xAxis: { tickLength: 0, tickLabelProps: { fontSize: 10 } },
                            yAxis: { ticks: 4, tickLabelProps: { fontSize: 10 } },
                            grid: { radialY: "circle" },
                            highlight: { lines: false },
                            tooltip: { context: { mode: "voronoi" } },
                        }}
                        padding={defaultChartPadding({ top: 10 })}
                    />
                </div>
            {:else}
                <div class="h-72 grid place-items-center">
                    <p class="text-sm text-on-surface-variant">No tag data available for these filters yet.</p>
                </div>
            {/if}
        </div>
    </div>

    <!-- : Charts row — test vs practice bars + score trend -->
    {#if timelineData.attempts.length > 0}
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
            <!-- Test vs Practice attempts per task -->
            <div class="bg-surface-container rounded-md p-6">
                <h3 class="text-sm font-semibold text-fg mb-1">Attempts per Task</h3>
                <p class="text-xs text-on-surface-variant mb-4">Test vs Practice breakdown</p>
                {#if taskAttemptData.length > 0}
                    <div class="h-56 w-full z-100">
                        <BarChart
                            class="fill-primary"
                            data={taskAttemptData}
                            x="title"
                            series={[
                                { key: "testAttempts", label: "Test Attempts", color: "var(--color-primary)" },
                                { key: "practiceAttempts", label: "Practice Attempts", color: "var(--color-tertiary)" },
                            ]}
                            seriesLayout="group"
                            props={{
                                xAxis: { tickLabelProps: { fontSize: 10 } },
                                yAxis: { tickLabelProps: { fontSize: 10 } },
                            }}
                        />
                    </div>
                {:else}
                    <div class="h-56 grid place-items-center">
                        <p class="text-sm text-on-surface-variant">No attempt data.</p>
                    </div>
                {/if}
            </div>

            <!-- Score trend over time -->
            <div class="bg-surface-container rounded-md p-6">
                <h3 class="text-sm font-semibold text-fg mb-1">Scores Over Time</h3>
                <p class="text-xs text-on-surface-variant mb-4">Chronological score trend</p>
                {#if scoreTrendData.length > 0}
                    <div class="h-56 w-full">
                        <AreaChart
                            data={scoreTrendData}
                            x="index"
                            y="score"
                            yDomain={[0, 100]}
                            color="var(--color-primary)"
                            props={{
                                xAxis: {
                                    tickLabelProps: { fontSize: 10 },
                                    format: (d: number) => {
                                        const item = scoreTrendData[d];
                                        return item
                                            ? new Date(item.date).toLocaleDateString(undefined, {
                                                  month: "short",
                                                  day: "numeric",
                                              })
                                            : "";
                                    },
                                },
                                yAxis: { tickLabelProps: { fontSize: 10 } },
                            }}
                        />
                    </div>
                {:else}
                    <div class="h-56 grid place-items-center">
                        <p class="text-sm text-on-surface-variant">No score data.</p>
                    </div>
                {/if}
            </div>
        </div>
    {/if}

    <!-- : Attempts table -->
    <div class="bg-surface-container rounded-md p-6 mb-8">
        <div class="flex items-center gap-2 mb-4">
            <Activity size={18} class="text-primary" />
            <h3 class="text-sm font-semibold text-fg">Attempt History</h3>
        </div>
        <AttemptsTable attempts={timelineData.attempts} tasks={timelineData.tasks} />
    </div>
{:else}
    <div class="text-center py-12 text-on-surface-variant">No data available for this trainee.</div>
{/if}
