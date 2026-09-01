<script lang="ts">
    import type { getBatchAttemptsSpec } from "@lms/shared/spec/analytics.spec";
    import type { z } from "zod";

    type AttemptsResponse = z.infer<
        (typeof getBatchAttemptsSpec)["responses"]["200"]["content"]["application/json"]["schema"]
    >;
    type Attempt = AttemptsResponse["attempts"][number];
    type TaskAggregate = AttemptsResponse["tasks"][number];

    type Props = {
        attempts: Attempt[];
        tasks: TaskAggregate[];
        showTraineeColumn?: boolean;
        traineeNames?: Record<string, { name: string; empId: string }>;
    };

    let { attempts, tasks, showTraineeColumn = false, traineeNames = {} }: Props = $props();

    type ModeFilter = "Test" | "Practice" | "All";
    type ContextFilter = "Assignment" | "Course" | "All";

    let activeMode = $state<ModeFilter>("All");
    let activeContext = $state<ContextFilter>("All");
    let selectedTaskId = $state<string | null>(null);
    let selectedTags = $state<string[]>([]);

    const allTags = $derived([...new Set(attempts.flatMap(a => a.tags))].sort());

    const taskAvgMap = $derived(new Map(tasks.map(t => [t.id, t.avgScore])));

    const filteredAttempts = $derived(
        attempts.filter(a => {
            if (activeMode !== "All") {
                if (activeMode === "Test" && a.isPractice !== false) return false;
                if (activeMode === "Practice" && a.isPractice !== true) return false;
            }
            if (activeContext !== "All") {
                if (activeContext === "Assignment" && a.type !== "Assignment") return false;
                if (activeContext === "Course" && a.type !== "CourseItem") return false;
            }
            if (selectedTaskId && a.taskId !== selectedTaskId) return false;
            if (selectedTags.length > 0 && !selectedTags.some(tag => a.tags.includes(tag))) return false;
            return true;
        }),
    );

    function toggleTag(tag: string) {
        selectedTags = selectedTags.includes(tag) ? selectedTags.filter(t => t !== tag) : [...selectedTags, tag];
    }
</script>

<div class="flex flex-col">
    <!-- : Filter bar -->
    <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-3">
        <h4 class="text-sm font-semibold text-fg">Detailed Attempt Log</h4>
        <div class="flex flex-wrap gap-2">
            <!-- Mode filter -->
            <div class="flex rounded-xs border border-outline-variant overflow-hidden">
                {#each ["Test", "All", "Practice"] as mode}
                    <button
                        type="button"
                        class="px-3 py-1.5 text-xs font-semibold transition-colors {activeMode === mode
                            ? 'bg-primary text-on-primary'
                            : 'text-on-surface-variant hover:bg-surface-container-high'}"
                        onclick={() => (activeMode = mode as ModeFilter)}
                    >
                        {mode}
                    </button>
                {/each}
            </div>
            <!-- Context filter -->
            <div class="flex rounded-xs border border-outline-variant overflow-hidden">
                {#each ["Assignment", "All", "Course"] as ctx}
                    <button
                        type="button"
                        class="px-3 py-1.5 text-xs font-semibold transition-colors {activeContext === ctx
                            ? 'bg-primary text-on-primary'
                            : 'text-on-surface-variant hover:bg-surface-container-high'}"
                        onclick={() => (activeContext = ctx as ContextFilter)}
                    >
                        {ctx}
                    </button>
                {/each}
            </div>
        </div>
    </div>

    <!-- : Task + tag filters -->
    <div class="flex flex-wrap gap-3 mb-4">
        <select
            class="text-xs bg-surface-container-high border border-outline-variant rounded-xs px-3 py-1.5 text-fg cursor-pointer"
            onchange={e => (selectedTaskId = e.currentTarget.value || null)}
        >
            <option value="">All Tasks</option>
            {#each tasks as t}
                <option value={t.id}>{t.title}</option>
            {/each}
        </select>

        {#if allTags.length > 0}
            <div class="flex flex-wrap gap-1">
                {#each allTags as tag}
                    <button
                        type="button"
                        class="text-[10px] px-2 py-0.5 rounded-full border transition-colors {selectedTags.includes(tag)
                            ? 'bg-primary text-on-primary border-primary'
                            : 'bg-surface-container-high text-on-surface-variant border-outline-variant hover:bg-surface-container-highest'}"
                        onclick={() => toggleTag(tag)}
                    >
                        {tag}
                    </button>
                {/each}
            </div>
        {/if}
    </div>

    <!-- : Attempts table -->
    <div class="overflow-x-auto rounded-md border border-outline-variant">
        <table class="w-full text-sm text-left">
            <thead class="text-xs text-on-surface-variant bg-surface-container-high border-b border-outline-variant">
                <tr>
                    <th class="px-4 py-3 font-medium text-center w-10"></th>
                    <th class="px-4 py-3 font-medium w-[30%]">Task</th>
                    {#if showTraineeColumn}
                        <th class="px-2 py-3 font-medium w-[12%]">Trainee</th>
                    {/if}
                    <th class="px-2 py-3 font-medium text-center w-[8%]">#</th>
                    <th class="px-2 py-3 font-medium w-[18%]">Tags</th>
                    <th class="px-2 py-3 font-medium text-center w-[10%]">Date</th>
                    <th class="px-2 py-3 font-medium text-center w-[10%]">Score</th>
                    <th class="px-2 py-3 font-medium text-center w-[7%]">Task Avg</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-outline-variant">
                {#if filteredAttempts.length > 0}
                    {#each filteredAttempts as a (a.taskId + a.attemptNumber + a.traineeId + (a.completedAt ?? a.updatedAt))}
                        {@const avgScore = taskAvgMap.get(a.taskId)}
                        {@const isAbove = avgScore != null && (a.percentageScore ?? 0) > avgScore + 5}
                        {@const isBelow = avgScore != null && (a.percentageScore ?? 0) < avgScore - 5}
                        <tr class="hover:bg-surface-container-high transition-colors">
                            <!-- Context + mode indicators -->
                            <td class="px-4 py-3">
                                <div class="flex flex-col gap-1 items-center">
                                    <span
                                        class="inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold border {a.type ===
                                        'CourseItem'
                                            ? 'border-tertiary/30 bg-tertiary/10 text-tertiary'
                                            : 'border-primary/30 bg-primary/10 text-primary'}"
                                    >
                                        {a.type === "CourseItem" ? "C" : "A"}
                                    </span>
                                    <span
                                        class="inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold border {a.isPractice ===
                                        true
                                            ? 'border-secondary/30 bg-secondary/10 text-secondary'
                                            : 'border-error/30 bg-error/10 text-error'}"
                                    >
                                        {a.isPractice === true ? "P" : "T"}
                                    </span>
                                </div>
                            </td>
                            <!-- Title -->
                            <td class="px-4 py-3 font-medium text-fg">
                                <span class="line-clamp-2">{a.title}</span>
                            </td>
                            <!-- Trainee -->
                            {#if showTraineeColumn}
                                <td class="px-2 py-3 whitespace-nowrap">
                                    <span
                                        class="text-xs font-semibold text-primary bg-primary/5 border border-primary/20 rounded-xs px-1.5 py-0.5"
                                    >
                                        {traineeNames[a.traineeId]?.empId ?? a.traineeId.slice(0, 8)}
                                    </span>
                                </td>
                            {/if}
                            <!-- Attempt number -->
                            <td class="px-2 py-3 text-center text-on-surface-variant font-medium">{a.attemptNumber}</td>
                            <!-- Tags -->
                            <td class="px-2 py-3">
                                <div class="flex flex-wrap gap-1 max-w-36">
                                    {#each a.tags.slice(0, 3) as tag}
                                        <span
                                            class="text-[10px] px-1.5 py-0 rounded-full bg-surface-container-highest text-on-surface-variant"
                                        >
                                            {tag}
                                        </span>
                                    {/each}
                                    {#if a.tags.length === 0}
                                        <span class="text-xs text-on-surface-variant/50">No tags</span>
                                    {/if}
                                </div>
                            </td>
                            <!-- Date -->
                            <td class="px-2 py-3 text-center text-xs text-on-surface-variant whitespace-nowrap">
                                {new Date(a.completedAt ?? a.updatedAt).toLocaleDateString()}
                            </td>
                            <!-- Score -->
                            <td class="px-2 py-3 text-center">
                                <div class="flex items-center justify-center gap-1">
                                    <span
                                        class="font-bold {isAbove
                                            ? 'text-primary'
                                            : isBelow
                                              ? 'text-error'
                                              : 'text-fg'}"
                                    >
                                        {a.percentageScore ?? 0}
                                    </span>
                                    {#if isAbove}<span class="text-primary text-xs">&gt;</span>{/if}
                                    {#if isBelow}<span class="text-error text-xs">&lt;</span>{/if}
                                </div>
                            </td>
                            <!-- Task average -->
                            <td class="px-2 py-3 text-center font-medium text-on-surface-variant">
                                {avgScore != null ? `${avgScore}` : "—"}
                            </td>
                        </tr>
                    {/each}
                {:else}
                    <tr>
                        <td colspan={showTraineeColumn ? 8 : 7} class="text-center py-8 text-on-surface-variant">
                            No matching attempts found.
                        </td>
                    </tr>
                {/if}
            </tbody>
        </table>
    </div>
</div>
