<script lang="ts">
    import type { QuestionSchema } from "@lms/shared/spec/question.spec";
    import type { TaskSchema } from "@lms/shared/spec/task.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import { statusValue } from "@/utils";

    type Task = z.infer<typeof TaskSchema>;
    type Question = z.infer<typeof QuestionSchema>;

    type Props = { task: Task | null; processId: string; open: boolean; onClose: () => void };

    let { task, processId, open, onClose }: Props = $props();

    let questions = $state<Question[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);

    const DIFFICULTY_STYLES: Record<string, string> = {
        Beginner: "bg-primary-container text-on-primary-container",
        Intermediate: "bg-tertiary-container text-on-tertiary-container",
        Advanced: "bg-error-container text-on-error-container",
    };

    $effect(() => {
        if (open && task) void fetchQuestions();
    });

    // Fetch all process questions, then keep only those linked to the task (in order)
    async function fetchQuestions() {
        if (!task) return;
        loading = true;
        loadError = null;
        try {
            const res = await client.question.process.$get({
                param: { process_id: processId },
                query: { limit: 9999 },
            });
            if (res.status === 200) {
                const all = res.data as Question[];
                const byId = new Map(all.map(q => [q.id, q] as const));
                questions = task.questions.map(id => byId.get(id)).filter((q): q is Question => !!q);
            } else {
                loadError = "Failed to load questions.";
            }
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    function correctOptions(q: Question): string {
        return q.options
            .filter(o => o.isCorrect)
            .map(o => o.text)
            .join(", ");
    }
</script>

{#if open}
    <div
        class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
        onclick={onClose}
        onkeydown={e => {
            if (e.key === "Escape") onClose();
        }}
        role="presentation"
    >
        <div
            class="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
            onclick={e => e.stopPropagation()}
            onkeydown={() => {}}
            role="dialog"
            aria-modal="true"
            aria-labelledby="task-preview-title"
            tabindex="-1"
        >
            <div class="flex items-center justify-between mb-6">
                <h3 id="task-preview-title" class="font-display text-lg font-bold text-fg">Preview</h3>
                <button
                    class="text-on-surface-variant hover:text-fg cursor-pointer"
                    onclick={onClose}
                    aria-label="Close"
                >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                </button>
            </div>

            {#if task}
                <!-- : Task metadata header -->
                <div class="mb-6">
                    <h4 class="font-display text-base font-semibold text-fg mb-1">{task.title}</h4>
                    <div class="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant">
                        <StatusBadge status={statusValue(task.status)} label={task.status} />
                        <span>{task.type}</span>
                        {#if task.duration}<span>· {task.duration} min</span>{/if}
                        {#if task.passingPercentage != null}<span>· pass {task.passingPercentage}%</span>{/if}
                        {#if task.maxAttempts}<span>· {task.maxAttempts} attempts</span>{/if}
                        {#if task.dueDate}<span>· due {new Date(task.dueDate).toLocaleDateString()}</span>{/if}
                    </div>
                    {#if task.description}
                        <p class="text-sm text-on-surface-variant mt-2">{task.description}</p>
                    {/if}
                </div>

                {#if task.type === "Randomized Quiz"}
                    <div class="rounded-md border border-outline-variant p-3 mb-6 text-xs text-on-surface-variant">
                        Randomized composition per attempt:
                        <span class="text-primary font-semibold">{task.numEasy ?? 0}</span> easy /
                        <span class="text-tertiary font-semibold">{task.numMedium ?? 0}</span> medium /
                        <span class="text-error font-semibold">{task.numHard ?? 0}</span> hard (drawn from {questions.length}
                        pool questions)
                    </div>
                {/if}

                {#if loading}
                    <div class="space-y-3">
                        {#each Array(3) as _}
                            <div class="h-20 bg-surface-container-high rounded animate-pulse"></div>
                        {/each}
                    </div>
                {:else if loadError}
                    <div
                        class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container"
                    >
                        {loadError}
                    </div>
                {:else if questions.length === 0}
                    <p class="text-sm text-on-surface-variant">No questions linked to this task.</p>
                {:else}
                    <div class="space-y-4">
                        {#each questions as q, i (q.id)}
                            <div class="bg-surface-container-low/40 border border-outline-variant rounded-md p-4">
                                <div class="flex items-start gap-2 mb-2">
                                    <span class="shrink-0 text-xs font-bold text-on-surface-variant">{i + 1}</span>
                                    <p class="text-sm text-fg flex-1">{q.text}</p>
                                    <span
                                        class="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full {DIFFICULTY_STYLES[
                                            q.difficulty
                                        ]}"
                                    >
                                        {q.difficulty}
                                    </span>
                                </div>
                                {#if q.type === "Objective" && q.options.length > 0}
                                    <ul class="space-y-1 ml-5">
                                        {#each q.options as opt}
                                            <li class="flex items-center gap-2 text-xs">
                                                <span
                                                    class="w-3.5 h-3.5 rounded-full border flex items-center justify-center {opt.isCorrect
                                                        ? 'bg-primary border-primary'
                                                        : 'border-outline-variant'}"
                                                >
                                                    {#if opt.isCorrect}
                                                        <svg
                                                            width="8"
                                                            height="8"
                                                            viewBox="0 0 24 24"
                                                            fill="none"
                                                            stroke="white"
                                                            stroke-width="3"
                                                        >
                                                            <polyline points="20 6 9 17 4 12" />
                                                        </svg>
                                                    {/if}
                                                </span>
                                                <span
                                                    class={opt.isCorrect
                                                        ? "text-fg font-semibold"
                                                        : "text-on-surface-variant"}>{opt.text}</span
                                                >
                                            </li>
                                        {/each}
                                    </ul>
                                {:else}
                                    <p class="text-xs text-on-surface-variant ml-5">
                                        Subjective — graded against the guideline.
                                    </p>
                                {/if}
                                {#if correctOptions(q)}
                                    <p class="text-xs text-on-surface-variant ml-5 mt-1.5">
                                        <span class="font-semibold">Correct:</span>
                                        {correctOptions(q)}
                                    </p>
                                {/if}
                            </div>
                        {/each}
                    </div>
                {/if}
            {/if}
        </div>
    </div>
{/if}
