<script lang="ts">
    import type { AttemptInfoSchema, QuizQuestionSchema } from "@lms/shared/spec/quiz.spec";
    import type { TaskSchema } from "@lms/shared/spec/task.spec";
    import { FiniteStateMachine } from "runed";
    import { untrack } from "svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";

    import { toast } from "../toast/toast.svelte";

    type Question = z.infer<typeof QuizQuestionSchema>;
    type AttemptInfo = z.infer<typeof AttemptInfoSchema>;
    type Answer = { questionId: string; selectedOptionIds: string[] };
    type Selections = Record<string, string[]>;

    type Props = {
        // Seed for the local attemptId state (from /attempt/latest). Owned locally after mount.
        attemptId: string | null;
        // The meta_assignment id — used as the path param for /quiz/questions and /quiz/attempt/latest.
        metaAssignmentId: string;
        task: z.infer<typeof TaskSchema>;
        // Enforced attempt cap for the meta_assignment — source of truth for attempts-remaining UI (not task.maxAttempts).
        maxAttempts: number;
        isPractice?: boolean | null;
        readOnly?: boolean;
        // /start callback; returns the new attempt row's id.
        onStart?: () => Promise<string | null | undefined>;
        // /submit callback; QuizPlayer builds the answers and refetches attempt info itself afterwards.
        onSubmit?: (answers: Answer[]) => Promise<boolean>;
    };

    let {
        attemptId,
        metaAssignmentId,
        task,
        maxAttempts,
        isPractice = false,
        readOnly = false,
        onStart,
        onSubmit,
    }: Props = $props();

    // Seeded from the prop once; owned locally afterwards. untrack avoids a reactive dependency on the prop.
    let attemptIdState = $state<string | null>(untrack(() => attemptId));
    let attemptInfo = $state<AttemptInfo | null>(null);
    let questions = $state<Question[]>([]);
    let selections = $state<Selections>({});
    let error = $state<string | null>(null);
    // Guards the autosave $effect from re-syncing the draft it just restored.
    let hydrated = $state(false);
    let syncTimer: ReturnType<typeof setTimeout> | undefined;

    // Lifecycle: idle → loading → active → submitting → submitted. review = loaded finished attempt, task = manager preview.
    type Phase = "idle" | "loading" | "active" | "submitting" | "submitted" | "review" | "task" | "error";
    type Event = "START" | "START_FAIL" | "LOADED" | "LOAD_FAIL" | "SUBMIT" | "SUBMIT_OK" | "SUBMIT_FAIL" | "RETRY";

    function initialPhase(): Phase {
        if (readOnly) return "task";
        if (attemptIdState) return "loading";
        return "idle";
    }

    // Async work lives in _enter hooks; they dispatch the outcome event when the await resolves.
    const fsm = new FiniteStateMachine<Phase, Event>(initialPhase(), {
        idle: { START: "loading" },
        loading: {
            _enter: () => void loadAttempt(),
            LOADED: info => {
                const attempt = info as AttemptInfo;
                return attempt.status === "Completed" || attempt.status === "Failed" ? "review" : "active";
            },
            LOAD_FAIL: "error",
            START_FAIL: "idle",
        },
        active: { SUBMIT: "submitting" },
        submitting: { _enter: () => void submitAttempt(), SUBMIT_OK: "submitted", SUBMIT_FAIL: "active" },
        submitted: {},
        review: {},
        task: { _enter: () => void loadAttempt() },
        error: { RETRY: "loading" },
    });

    const phase = $derived(fsm.current);
    const interactive = $derived(phase === "active");
    const allAnswered = $derived(questions.every(q => (selections[q.id]?.length ?? 0) > 0));
    const answeredCount = $derived(questions.filter(q => (selections[q.id]?.length ?? 0) > 0).length);
    const passed = $derived(attemptInfo?.status === "Completed");
    // Practice is ungraded with unlimited attempts; only Test mode counts against maxAttempts.
    const attemptsRemaining = $derived(
        isPractice ? null : Math.max(0, maxAttempts - (attemptInfo?.attemptNumber ?? 0)),
    );

    async function loadAttempt() {
        error = null;
        hydrated = false;
        try {
            if (!attemptIdState && !readOnly) {
                const newId = await onStart?.();
                if (!newId) {
                    fsm.send("START_FAIL");
                    return;
                }
                attemptIdState = newId;
            }
            const id = attemptIdState;
            if (!id) return;

            const [qRes, aRes] = await Promise.all([
                client.quiz.questions.$get({
                    param: { meta_assignment_id: metaAssignmentId },
                    query: { attempt_id: id },
                }),
                readOnly ? Promise.resolve(null) : client.quiz.attempt.$get({ param: { attempt_id: id } }),
            ]);

            if (qRes.status !== 200) {
                error = "Failed to load quiz questions.";
                fsm.send("LOAD_FAIL");
                return;
            }
            questions = qRes.data as Question[];

            if (aRes && aRes.status === 200) {
                attemptInfo = aRes.data as AttemptInfo;
                restoreAnswers(attemptInfo);
                hydrated = true;
                fsm.send("LOADED", attemptInfo);
            } else if (aRes) {
                error = "Failed to load attempt info.";
                fsm.send("LOAD_FAIL");
                return;
            }
            hydrated = true;
        } catch {
            error = "Unable to reach the server.";
            fsm.send("LOAD_FAIL");
        }
    }

    function restoreAnswers(info: AttemptInfo) {
        if (!info.answers) return;
        const restored: Selections = {};
        for (const a of info.answers) restored[a.questionId] = a.selectedOptionIds;
        selections = restored;
        toast.info({ title: "Draft Restored", description: "Your saved answers have been restored." });
    }

    // Autosave draft answers while active (debounced).
    $effect(() => {
        const _selections = selections;
        void _selections;
        if (!hydrated || readOnly || !attemptIdState || phase !== "active") return;
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => void syncDraft(), 2000);
    });

    // Snapshot of current selections in answer-payload shape, used by autosave and submit.
    const answers = $derived(questions.map(q => ({ questionId: q.id, selectedOptionIds: selections[q.id] ?? [] })));

    async function syncDraft() {
        const id = attemptIdState;
        if (!id) return;
        try {
            await client.quiz.sync.$patch({ param: { attempt_id: id }, json: { answers } });
        } catch {
            // Non-critical — the next sync or submit will retry.
        }
    }

    function toggleOption(questionId: string, optionId: string, allowMultiple: boolean) {
        const current = selections[questionId] ?? [];
        const next = current.includes(optionId)
            ? current.filter(id => id !== optionId)
            : allowMultiple
              ? [...current, optionId]
              : [optionId];
        selections = { ...selections, [questionId]: next };
    }

    async function submitAttempt() {
        clearTimeout(syncTimer);
        try {
            const ok = await onSubmit?.(answers);
            if (ok && attemptIdState) {
                const res = await client.quiz.attempt.$get({ param: { attempt_id: attemptIdState } });
                if (res.status === 200) {
                    attemptInfo = res.data as AttemptInfo;
                    restoreAnswers(attemptInfo);
                    fsm.send("SUBMIT_OK");
                } else {
                    fsm.send("SUBMIT_FAIL");
                }
            } else {
                fsm.send("SUBMIT_FAIL");
            }
        } catch {
            fsm.send("SUBMIT_FAIL");
        }
    }

    const DIFFICULTY_STYLES: Record<string, string> = {
        Beginner: "bg-primary-container text-on-primary-container",
        Intermediate: "bg-tertiary-container text-on-tertiary-container",
        Advanced: "bg-error-container text-on-error-container",
    };
</script>

<!-- : Result card — shown alone right after submitting; above the questions in review -->
{#snippet resultCard()}
    {#if attemptInfo}
        <div class="bg-surface-container rounded-md p-8 text-center space-y-2">
            <p class="text-5xl font-bold {passed ? 'text-primary' : 'text-error'}">
                {attemptInfo.percentageScore ?? 0}%
            </p>
            <p class="text-base font-semibold {passed ? 'text-primary' : 'text-error'}">
                {passed ? "Passed" : "Not Passed"}
            </p>
            {#if isPractice}
                <p class="text-xs text-on-surface-variant">Practice • unlimited attempts</p>
            {:else if attemptsRemaining === 0}
                <p class="text-sm text-on-surface-variant">
                    No attempts remaining. Final score {attemptInfo.percentageScore ?? 0}%. Please contact your trainer.
                </p>
            {:else}
                <p class="text-xs text-on-surface-variant">
                    Attempt {attemptInfo.attemptNumber} of {maxAttempts}
                    {#if attemptsRemaining !== null}• {attemptsRemaining} attempt{attemptsRemaining === 1 ? "" : "s"} remaining{/if}
                </p>
            {/if}
        </div>
    {/if}
{/snippet}

<div class="space-y-6">
    <!-- : Quiz header: title, metadata, practice/test badge -->
    <div>
        <div class="flex items-center justify-between gap-3 mb-1">
            <span></span>
            <h2 class="font-display text-xl font-bold text-fg">{task.title}</h2>
            <span
                class="text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full {isPractice
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-error-container text-on-error-container'}"
            >
                {isPractice ? "Practice" : "Test"}
            </span>
        </div>
        <div class="flex flex-wrap whitespace-pre items-center gap-3 text-xs text-on-surface-variant">
            <span>{task.type}</span>
            {#if task.duration}
                <span>•</span>
                <span>{task.duration} min</span>
            {/if}
            {#if task.passingPercentage != null}
                <span>•</span>
                <span>pass {task.passingPercentage}%</span>
            {/if}
            <span>•</span>
            <span>{maxAttempts} attempts</span>
            {#if task.type === "Randomized Quiz"}
                <span>•</span>
                <span>{task.numEasy ?? 0} easy / {task.numMedium ?? 0} medium / {task.numHard ?? 0} hard</span>
            {:else}
                <span>•</span>
                <span>{task.questions.length} questions</span>
            {/if}
        </div>
        {#if task.type === "Randomized Quiz" && phase === "active" && attemptInfo}
            <p class="text-xs text-on-surface-variant mt-2">
                Drawing {questions.length} questions per attempt from a pool of {task.questions.length}. Attempt {attemptInfo.attemptNumber}.
            </p>
        {/if}
        {#if task.description}
            <p class="text-sm text-on-surface-variant mt-2">{task.description}</p>
        {/if}
    </div>

    {#if phase === "idle"}
        <!-- : Start screen — no questions until /start resolves the attempt and its question subset -->
        <div class="bg-surface-container rounded-md p-8 text-center">
            {#if task.description}
                <p class="text-sm text-on-surface-variant mb-6">{task.description}</p>
            {/if}
            <Button onclick={() => fsm.send("START")}>Start Quiz</Button>
        </div>
    {:else if phase === "loading"}
        <div class="animate-pulse space-y-4">
            {#each Array(3) as _}
                <div class="h-24 bg-surface-container-high rounded"></div>
            {/each}
        </div>
    {:else if phase === "error"}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {error}
            <div class="mt-3">
                <Button onclick={() => fsm.send("RETRY")}>Retry</Button>
            </div>
        </div>
    {:else if phase === "submitted" && attemptInfo}
        {@render resultCard()}
    {:else if questions.length === 0}
        <p class="text-sm text-on-surface-variant">No questions in this quiz.</p>
    {:else}
        {#if phase === "review" && attemptInfo}
            {@render resultCard()}
        {/if}

        <!-- : Question list -->
        <div class="space-y-4">
            {#each questions as q, i (q.id)}
                <div class="bg-surface-container border border-outline-variant rounded-md p-5">
                    <div class="flex items-start gap-3 mb-3">
                        <span class="shrink-0 text-sm font-bold text-on-surface-variant">{i + 1}</span>
                        <p class="text-sm text-fg flex-1">{q.text}</p>
                        <span
                            class="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full {DIFFICULTY_STYLES[
                                q.difficulty
                            ]}"
                        >
                            {q.difficulty}
                        </span>
                    </div>
                    {#if q.allowMultiple}
                        <p class="text-xs text-on-surface-variant mb-2">Select all that apply.</p>
                    {/if}
                    <ul class="space-y-2 ml-5">
                        {#each q.options as opt (opt.id)}
                            {@const selected = (selections[q.id] ?? []).includes(opt.id)}
                            <li>
                                <button
                                    type="button"
                                    class="w-full flex items-center gap-2.5 text-left text-sm p-2 rounded border transition-colors
										{selected ? 'border-primary bg-primary/5 text-fg' : 'border-outline-variant text-on-surface-variant'}
										{interactive ? 'hover:border-primary/50 cursor-pointer' : ''}"
                                    onclick={() => interactive && toggleOption(q.id, opt.id, q.allowMultiple)}
                                    disabled={!interactive}
                                >
                                    <span
                                        class="w-4 h-4 shrink-0 {q.allowMultiple
                                            ? 'rounded-sm'
                                            : 'rounded-full'} border-2 flex items-center justify-center
										{selected ? 'bg-primary border-primary' : 'border-outline-variant'}"
                                    >
                                        {#if selected}
                                            <svg
                                                width="10"
                                                height="10"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="white"
                                                stroke-width="3"
                                            >
                                                <polyline points="20 6 9 17 4 12" />
                                            </svg>
                                        {/if}
                                    </span>
                                    <span class={selected ? "text-fg font-semibold" : ""}>{opt.text}</span>
                                </button>
                            </li>
                        {/each}
                    </ul>
                </div>
            {/each}
        </div>

        <!-- : Quiz actions -->
        {#if phase === "active" || phase === "submitting"}
            <div class="flex items-center justify-between gap-4 pt-2">
                <p class="text-xs text-on-surface-variant">
                    {answeredCount} of {questions.length} answered
                    {#if phase === "active" && !allAnswered}• answer all to submit{/if}
                </p>
                <Button onclick={() => fsm.send("SUBMIT")} disabled={phase === "submitting" || !allAnswered}>
                    {phase === "submitting" ? "Submitting…" : "Submit Quiz"}
                </Button>
            </div>
        {/if}
    {/if}
</div>
