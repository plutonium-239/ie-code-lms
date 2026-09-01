<script lang="ts">
    import type { AssignmentSchema } from "@lms/shared/spec/assignment.spec";
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { ItemSchema } from "@lms/shared/spec/course.spec";
    import type { TaskSchema } from "@lms/shared/spec/task.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import ContentViewer from "@/lib/content/ContentViewer.svelte";
    import QuizPlayer from "@/lib/player/QuizPlayer.svelte";

    type Item = z.infer<typeof ItemSchema>;
    type Assignment = z.infer<typeof AssignmentSchema>;
    type Content = z.infer<typeof ContentSchema>;
    type Task = z.infer<typeof TaskSchema>;
    type Answer = { questionId: string; selectedOptionIds: string[] };

    interface Props {
        // Seed for the local attemptId state (from /attempt/latest). Owned locally after mount.
        attemptId: string | null;
        // `item` is either a course item or a standalone assignment — both carry `metaAssignment` with `type`/`contentId`/`isPractice`.
        item: Item | Assignment;
        // Required only when item.metaAssignment.type === "Task".
        task?: Task;
        readOnly?: boolean;
        // /start callback; returns the new attempt row's id.
        onStart?: () => Promise<string | null | undefined>;
        // /submit callback; QuizPlayer builds the answers and refetches attempt info itself afterwards.
        onSubmit?: (answers: Answer[]) => Promise<boolean>;
    }

    let { attemptId, item, task, readOnly = false, onStart, onSubmit }: Props = $props();

    const meta = $derived(item.metaAssignment);
    const isContent = $derived(meta.type === "Content");
    const isTask = $derived(meta.type === "Task");

    let content = $state<Content | null>(null);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    // Player-owned action flags for the content branch's Start/Mark-complete buttons.
    let starting = $state(false);
    let submitting = $state(false);

    // Phase: no attemptId → "start"; attemptId present → "active" (the QuizPlayer manages its own sub-phases).
    const phase = $derived<"start" | "active">(attemptId ? "active" : "start");

    $effect(() => {
        void fetchReferenced();
    });

    // For content items, load the Content record; task records arrive as a prop.
    async function fetchReferenced() {
        loading = true;
        loadError = null;
        content = null;
        try {
            if (isContent && meta.contentId) {
                const res = await client.content.$get({ param: { content_id: meta.contentId } });
                if (res.status === 200) content = res.data as Content;
                else loadError = "Failed to load content.";
            }
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    async function handleStart() {
        if (starting) return;
        starting = true;
        try {
            await onStart?.();
        } finally {
            starting = false;
        }
    }

    async function handleSubmit(answers: Answer[]): Promise<boolean> {
        if (submitting) return false;
        submitting = true;
        try {
            return (await onSubmit?.(answers)) ?? false;
        } finally {
            submitting = false;
        }
    }
</script>

{#if loading}
    <div class="animate-pulse space-y-3">
        <div class="h-6 bg-surface-container-high rounded w-1/3"></div>
        <div class="h-4 bg-surface-container-high rounded w-1/2"></div>
        <div class="h-40 bg-surface-container-high rounded"></div>
    </div>
{:else if loadError}
    <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
        {loadError}
    </div>
{:else if isContent && content}
    <!-- : Content player: embedded viewer + content-state actions -->
    <div class="space-y-4">
        <div>
            <h2 class="font-display text-xl font-bold text-fg mb-1">{content.title}</h2>
            <p class="text-xs text-on-surface-variant">
                {content.type}
                {#if content.videoLength}· {content.videoLength} min{/if}
                {#if content.difficultyLevel}· {content.difficultyLevel}{/if}
            </p>
        </div>
        <div class="h-[60vh] min-h-[320px]">
            <ContentViewer {content} />
        </div>
        {#if !readOnly}
            {#if phase === "active"}
                <Button onclick={() => handleSubmit([])} disabled={submitting}>
                    {submitting ? "Marking complete…" : "Mark as Complete"}
                </Button>
            {:else if phase === "start"}
                <Button onclick={handleStart} disabled={starting}>
                    {starting ? "Starting…" : "Start"}
                </Button>
            {/if}
        {/if}
    </div>
{:else if isTask && task}
    <QuizPlayer
        {attemptId}
        metaAssignmentId={meta.id}
        maxAttempts={meta.maxAttempts}
        isPractice={meta.isPractice}
        {task}
        {readOnly}
        {onStart}
        {onSubmit}
    />
{:else}
    <p class="text-sm text-on-surface-variant">This item has no viewable content.</p>
{/if}
