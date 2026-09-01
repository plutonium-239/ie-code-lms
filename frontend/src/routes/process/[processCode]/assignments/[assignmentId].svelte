<script lang="ts">
    import type { AssignmentSchema } from "@lms/shared/spec/assignment.spec";
    import type { AttemptInfoSchema } from "@lms/shared/spec/quiz.spec";
    import type { TaskSchema } from "@lms/shared/spec/task.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import Player from "@/lib/player/Player.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { route } from "@/stores/router";
    import { TASK_CONTENT_BADGE } from "@/utils";

    type Assignment = z.infer<typeof AssignmentSchema>;
    type AttemptInfo = z.infer<typeof AttemptInfoSchema>;
    type Task = z.infer<typeof TaskSchema>;
    type Answer = { questionId: string; selectedOptionIds: string[] };

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const assignmentId = $derived(route.params.assignmentId!);

    let assignment = $state<Assignment | null>(null);
    let taskRecord = $state<Task | null>(null);
    // Carries the id (attemptId) the Player needs.
    let latestAttempt = $state<AttemptInfo | null>(null);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let actionError = $state<string | null>(null);

    $effect(() => {
        void fetchAssignment();
    });

    // Route only reads state — start/submit happen inside the Player/QuizPlayer.
    async function fetchAssignment() {
        loading = true;
        loadError = null;
        try {
            const res = await client.assignment.$get({ param: { assignment_id: assignmentId } });
            if (res.status !== 200) {
                loadError = "Failed to load assignment.";
                return;
            }
            assignment = res.data as Assignment;

            if (assignment.metaAssignment.type === "Task" && assignment.metaAssignment.taskId) {
                const taskRes = await client.task.$get({ param: { task_id: assignment.metaAssignment.taskId } });
                if (taskRes.status === 200) taskRecord = taskRes.data as Task;
                await fetchLatestAttempt();
            }
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    async function fetchLatestAttempt() {
        if (!assignment) return;
        try {
            const res = await client.quiz.attempt.latest.$get({
                param: { type: "Assignment", quiz_id: assignment.id },
            });
            latestAttempt = res.status === 200 ? (res.data as AttemptInfo) : null;
        } catch {
            latestAttempt = null;
        }
    }

    const attemptId = $derived(latestAttempt?.id ?? null);

    // Calls /assignment/start and returns the new attempt id; reloads latest attempt for the host state.
    async function handleStart(): Promise<string | null | undefined> {
        if (!assignment) return null;
        const res = await client.assignment.start.$patch({ param: { assignment_id: assignment.id } });
        if (res.status !== 200) return null;
        const attempt = res.data as { id: string };
        void fetchLatestAttempt();
        return attempt.id;
    }

    async function handleSubmit(answers: Answer[]): Promise<boolean> {
        if (!assignment) return false;
        actionError = null;
        try {
            const res = await client.assignment.submit.$patch({
                param: { assignment_id: assignment.id },
                json: { answers },
            });
            if (res.status === 200) {
                assignment = res.data as Assignment;
                return true;
            } else if (res.status === 422) {
                actionError = (res.data as { message: string })?.message ?? "Cannot submit this assignment.";
            }
        } catch {
            actionError = "Unable to reach the server.";
        }
        return false;
    }

    function formatDate(iso: string): string {
        return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }
</script>

<div class="px-8 py-10">
    {#if loading}
        <div class="animate-pulse space-y-4">
            <div class="h-6 bg-surface-container-high rounded w-1/3"></div>
            <div class="h-40 bg-surface-container-high rounded"></div>
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else if assignment}
        <!-- : Assignment header — type + status badges -->
        <div class="flex items-center justify-between mb-2">
            <div class="flex items-center gap-3">
                <StatusBadge
                    status={TASK_CONTENT_BADGE[assignment.metaAssignment.type]}
                    label={assignment.metaAssignment.type}
                />
            </div>
            <p class="text-xs text-on-surface-variant">
                Assigned {formatDate(assignment.createdAt)}
                •
                <span class="text-on-surface">Due {formatDate(assignment.metaAssignment.dueDate)}</span>
            </p>
        </div>

        {#if actionError}
            <div
                class="rounded-md px-5 py-3 text-sm leading-relaxed bg-error-container text-on-error-container mb-4"
                role="alert"
            >
                {actionError}
            </div>
        {/if}

        {#if assignment.metaAssignment.type === "Content"}
            <Player {attemptId} item={assignment} onSubmit={handleSubmit} />
        {:else if assignment.metaAssignment.type === "Task" && taskRecord}
            <Player {attemptId} item={assignment} task={taskRecord} onStart={handleStart} onSubmit={handleSubmit} />
        {/if}
    {/if}
</div>
