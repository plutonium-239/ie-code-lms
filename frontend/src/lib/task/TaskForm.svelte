<script lang="ts">
    import { taskTypeValues, publishStatusValues } from "@lms/shared/enums";
    import type { GeneratedSessionSchema } from "@lms/shared/spec/generated-session.spec";
    import type { QuestionSchema } from "@lms/shared/spec/question.spec";
    import type { TagSchema } from "@lms/shared/spec/tag.spec";
    import type { TaskSchema } from "@lms/shared/spec/task.spec";
    import { untrack } from "svelte";
    import type { z } from "zod";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import SegmentedControl from "@/lib/components/SegmentedControl.svelte";
    import SegmentedControlOption from "@/lib/components/SegmentedControlOption.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import InlineQuestionForm from "@/lib/question/QuestionForm.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    type Task = z.infer<typeof TaskSchema>;
    type Question = z.infer<typeof QuestionSchema>;
    type Session = z.infer<typeof GeneratedSessionSchema>;
    type Tag = z.infer<typeof TagSchema>;
    type TaskType = (typeof taskTypeValues)[number];
    type Status = (typeof publishStatusValues)[number];

    type Props = {
        mode: "create" | "edit";
        task?: Task;
        processId: string;
        onClose: () => void;
        onSaved: () => Promise<void>;
    };

    let { mode, task, processId, onClose, onSaved }: Props = $props();

    // Builder stage: 1 = metadata, 2 = question selection
    let stage = $state<1 | 2>(1);

    // Metadata form values (kept as strings for input binding; coerced on submit)
    let form = $state({
        title: "",
        type: "Quiz" as TaskType | "",
        description: "",
        dueDate: "",
        maxAttempts: "3",
        duration: "",
        passingPercentage: "",
        numEasy: "0",
        numMedium: "0",
        numHard: "0",
        status: "Draft" as Status,
    });

    // Per-field validity flags, synced from TextInput via bind:invalid
    let invalid = $state({ title: false, duration: false, maxAttempts: false, passingPercentage: false });

    let submitting = $state(false);

    // Question selection state
    let bankQuestions = $state<Question[]>([]);
    let sessions = $state<Session[]>([]);
    let sessionQuestions = $state<Question[]>([]);
    let tags = $state<Tag[]>([]);
    let selectionLoading = $state(false);
    let selectedIds = $state<string[]>([]);
    let poolSearch = $state("");
    let showInlineQuestionForm = $state(false);

    const DIFFICULTY_STYLES: Record<string, string> = {
        Beginner: "bg-primary-container text-on-primary-container",
        Intermediate: "bg-tertiary-container text-on-tertiary-container",
        Advanced: "bg-error-container text-on-error-container",
    };

    const isRandomized = $derived(form.type === "Randomized Quiz");
    const fieldLock = $derived(mode === "edit" && task ? task.status !== "Draft" : false);

    // All selectable questions keyed by id (bank published + published questions from sessions)
    const questionById = $derived.by(() => {
        const map = new Map<string, Question>();
        for (const q of bankQuestions) map.set(q.id, q);
        for (const q of sessionQuestions) map.set(q.id, q);
        return map;
    });

    const selectedQuestions = $derived(selectedIds.map(id => questionById.get(id)).filter((q): q is Question => !!q));

    const breakdown = $derived.by(() => {
        let easy = 0,
            medium = 0,
            hard = 0;
        for (const q of selectedQuestions) {
            if (q.difficulty === "Beginner") easy++;
            else if (q.difficulty === "Intermediate") medium++;
            else if (q.difficulty === "Advanced") hard++;
        }
        return { easy, medium, hard, total: selectedQuestions.length };
    });

    // For randomized quizzes: does the pool cover maxAttempts attempts at each difficulty?
    const poolCoverage = $derived.by(() => {
        if (!isRandomized) return { ok: true, gaps: [] as string[] };
        const attempts = Number(form.maxAttempts) || 3;
        const needEasy = Number(form.numEasy) * attempts;
        const needMedium = Number(form.numMedium) * attempts;
        const needHard = Number(form.numHard) * attempts;
        const gaps: string[] = [];
        if (breakdown.easy < needEasy) gaps.push(`easy: need ${needEasy}, have ${breakdown.easy}`);
        if (breakdown.medium < needMedium) gaps.push(`medium: need ${needMedium}, have ${breakdown.medium}`);
        if (breakdown.hard < needHard) gaps.push(`hard: need ${needHard}, have ${breakdown.hard}`);
        return { ok: gaps.length === 0, gaps };
    });

    // Cross-field validation: randomized quiz needs at least one question per attempt
    const compositionValid = $derived(
        !isRandomized || Number(form.numEasy) + Number(form.numMedium) + Number(form.numHard) > 0,
    );

    // Stage-1 gate: every metadata field valid + composition valid (if randomized)
    const metadataValid = $derived(
        !invalid.title && !invalid.duration && !invalid.maxAttempts && !invalid.passingPercentage && compositionValid,
    );

    // Stage-2 gate: at least one question selected
    const selectionValid = $derived(selectedIds.length > 0);

    // Per-field zod mini schemas (front-end validation only; API contract lives in shared/spec)
    const titleSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Title is required."));
    const durationSchema = zMini
        .string()
        .check(zMini.refine(v => !v || (!isNaN(Number(v)) && Number(v) >= 1), "Must be a positive number."));
    const maxAttemptsSchema = zMini
        .string()
        .check(zMini.refine(v => !v || (!isNaN(Number(v)) && Number(v) >= 1), "Must be at least 1."));
    const passingPercentageSchema = zMini
        .string()
        .check(
            zMini.refine(
                v => !v || (!isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100),
                "Must be between 0 and 100.",
            ),
        );

    // Initialise from the task prop (edit) or defaults (create) on mount — parent owns the {#if}.
    untrack(() => {
        if (mode === "edit" && task) {
            form.title = task.title;
            form.type = task.type;
            form.description = task.description ?? "";
            form.dueDate = task.dueDate ? toLocalDatetimeInput(task.dueDate) : "";
            form.maxAttempts = task.maxAttempts?.toString() ?? "3";
            form.duration = task.duration?.toString() ?? "";
            form.passingPercentage = task.passingPercentage?.toString() ?? "";
            form.numEasy = task.numEasy?.toString() ?? "0";
            form.numMedium = task.numMedium?.toString() ?? "0";
            form.numHard = task.numHard?.toString() ?? "0";
            form.status = task.status;
            selectedIds = [...task.questions];
        }
    });
    void fetchSelectionData();

    function toLocalDatetimeInput(iso: string): string {
        const d = new Date(iso);
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    async function fetchSelectionData() {
        selectionLoading = true;
        try {
            const [bankRes, inlineRes, sessionsRes, tagsRes] = await Promise.all([
                client.question.process.$get({
                    param: { process_id: processId },
                    query: { source: "Manual", status: "Published", limit: 9999 },
                }),
                client.question.process.$get({
                    param: { process_id: processId },
                    query: { source: "AI", status: "Published", limit: 9999 },
                }),
                client.generatedSession.all.$get({ param: { process_id: processId } }),
                client.tag.process.$get({ param: { process_id: processId }, query: {} }),
            ]);
            if (bankRes.status === 200) bankQuestions = bankRes.data as Question[];
            if (inlineRes.status === 200) sessionQuestions = inlineRes.data as Question[];
            if (sessionsRes.status === 200) sessions = sessionsRes.data as Session[];
            if (tagsRes.status === 200) tags = tagsRes.data as Tag[];
        } catch {
            // Non-critical — selection lists stay empty
        } finally {
            selectionLoading = false;
        }
    }

    async function checkTitleAvailability(): Promise<boolean> {
        if (!form.title.trim()) return true;
        const res = await client.task.checkTitle.$get({
            param: { process_id: processId },
            query: { title: form.title.trim() },
        });
        if (res.status === 200) return res.data.available;
        return true;
    }

    function buildCreatePayload() {
        return {
            title: form.title.trim(),
            type: form.type as TaskType,
            processId,
            description: form.description.trim() || undefined,
            dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : undefined,
            maxAttempts: form.maxAttempts ? Number(form.maxAttempts) : undefined,
            duration: form.duration ? Number(form.duration) : undefined,
            passingPercentage: form.passingPercentage ? Number(form.passingPercentage) : undefined,
            questions: selectedIds,
            numEasy: isRandomized ? Number(form.numEasy) : undefined,
            numMedium: isRandomized ? Number(form.numMedium) : undefined,
            numHard: isRandomized ? Number(form.numHard) : undefined,
        };
    }

    function buildUpdatePayload() {
        const payload: Record<string, unknown> = {
            title: form.title.trim(),
            description: form.description.trim() || undefined,
            dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : undefined,
            maxAttempts: form.maxAttempts ? Number(form.maxAttempts) : undefined,
            duration: form.duration ? Number(form.duration) : undefined,
            questions: selectedIds,
            status: form.status,
        };
        if (isRandomized) {
            payload.numEasy = Number(form.numEasy);
            payload.numMedium = Number(form.numMedium);
            payload.numHard = Number(form.numHard);
        }
        if (!fieldLock) {
            payload.type = form.type as TaskType;
            payload.passingPercentage = form.passingPercentage ? Number(form.passingPercentage) : undefined;
        }
        return payload;
    }

    async function handleSubmit() {
        if (!metadataValid) {
            stage = 1;
            return;
        }
        if (!selectionValid) {
            stage = 2;
            return;
        }
        if (isRandomized && !poolCoverage.ok) {
            // Allow submit — the backend will enforce; warn but don't hard-block
            toast.warning({ description: "The pool may not cover all attempts. The server may reject it." });
        }

        submitting = true;
        try {
            if (mode === "create") {
                if (!form.type) return;
                const available = await checkTitleAvailability();
                if (!available) {
                    invalid.title = true;
                    stage = 1;
                    return;
                }
                const res = await client.task.create.$post({ json: buildCreatePayload() });
                if (res.status === 201) {
                    toast.success({ description: "Task created." });
                    onClose();
                    await onSaved();
                } else {
                    toast.error({
                        description: (res.data as { message?: string })?.message ?? "Failed to create task.",
                    });
                }
            } else {
                if (!task) return;
                const res = await client.task.update.$patch({
                    param: { task_id: task.id },
                    json: buildUpdatePayload(),
                });
                if (res.status === 200) {
                    toast.success({ description: "Task updated." });
                    onClose();
                    await onSaved();
                } else if (res.status === 404) {
                    toast.error({ description: "Task not found." });
                } else {
                    toast.error({
                        description: (res.data as { message?: string })?.message ?? "Failed to update task.",
                    });
                }
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            submitting = false;
        }
    }

    // Filter the bank question pool by the search box
    const filteredBank = $derived(
        poolSearch.trim()
            ? bankQuestions.filter(q => q.text.toLowerCase().includes(poolSearch.toLowerCase()))
            : bankQuestions,
    );
</script>

<div
    class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
    onclick={onClose}
    onkeydown={e => {
        if (e.key === "Escape") onClose();
    }}
    role="presentation"
>
    <div
        class="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
        onclick={e => e.stopPropagation()}
        onkeydown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby={mode === "create" ? "create-task-title" : "edit-task-title"}
        tabindex="-1"
    >
        <!-- : Builder header: title + stage indicator -->
        <div class="flex items-center justify-between mb-6">
            <div>
                <h3
                    id={mode === "create" ? "create-task-title" : "edit-task-title"}
                    class="font-display text-lg font-bold text-fg"
                >
                    {mode === "create" ? "Create Task" : "Edit Task"}
                </h3>
                <p class="text-xs text-on-surface-variant mt-0.5">
                    Stage {stage} of 2 — {stage === 1 ? "details" : "question selection"}
                </p>
            </div>
            <button class="text-on-surface-variant hover:text-fg cursor-pointer" onclick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>

        {#if fieldLock}
            <div
                class="mb-4 rounded-md px-4 py-3 text-xs leading-relaxed bg-tertiary-container text-on-tertiary-container"
                role="status"
            >
                This task is {task?.status}. Type, questions, and passing score are locked; only the other details and
                status can change.
            </div>
        {/if}

        {#if stage === 1}
            <!-- : Stage 1 — metadata -->
            <form
                class="space-y-4"
                onsubmit={e => {
                    e.preventDefault();
                    if (metadataValid) stage = 2;
                }}
            >
                <div>
                    <TextInput
                        id="task-title"
                        label="Title"
                        placeholder="e.g. Onboarding Final Quiz"
                        required
                        bind:value={form.title}
                        schema={titleSchema}
                        bind:invalid={invalid.title}
                    />
                </div>

                <div class="grid grid-cols-2 gap-4">
                    <div>
                        <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Type</span>
                        <SegmentedControl bind:value={form.type} ariaLabel="Task type" disabled={fieldLock}>
                            {#each taskTypeValues as t}
                                <SegmentedControlOption value={t} label={t} />
                            {/each}
                        </SegmentedControl>
                    </div>
                    {#if mode === "edit"}
                        <div>
                            <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Status</span>
                            <select
                                id="task-status"
                                class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 focus:outline-2 focus:outline-primary"
                                bind:value={form.status}
                            >
                                {#each publishStatusValues as s}
                                    <option value={s}>{s}</option>
                                {/each}
                            </select>
                        </div>
                    {/if}
                </div>

                <div>
                    <label for="task-description" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                        Description
                    </label>
                    <textarea
                        id="task-description"
                        class="w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100 min-h-[64px] resize-y"
                        placeholder="What this task assesses"
                        bind:value={form.description}
                    ></textarea>
                </div>

                <div class="grid grid-cols-3 gap-4">
                    <div>
                        <TextInput
                            id="task-duration"
                            type="number"
                            label="Duration (min)"
                            placeholder="e.g. 30"
                            bind:value={form.duration}
                            schema={durationSchema}
                            bind:invalid={invalid.duration}
                        />
                    </div>
                    <div>
                        <TextInput
                            id="task-attempts"
                            type="number"
                            label="Max attempts"
                            placeholder="3"
                            bind:value={form.maxAttempts}
                            schema={maxAttemptsSchema}
                            bind:invalid={invalid.maxAttempts}
                        />
                    </div>
                    <div>
                        <TextInput
                            id="task-passing"
                            type="number"
                            label="Passing %"
                            placeholder="e.g. 70"
                            disabled={fieldLock}
                            bind:value={form.passingPercentage}
                            schema={passingPercentageSchema}
                            bind:invalid={invalid.passingPercentage}
                        />
                    </div>
                </div>

                <div>
                    <label for="task-due" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                        Due date
                    </label>
                    <input
                        id="task-due"
                        type="datetime-local"
                        class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 focus:outline-2 focus:outline-primary"
                        bind:value={form.dueDate}
                    />
                </div>

                {#if isRandomized}
                    <!-- : Randomized quiz composition -->
                    <div class="rounded-md border border-outline-variant p-4 bg-surface-container-low/50">
                        <p class="text-sm font-semibold text-on-surface-variant mb-3">Questions per attempt</p>
                        <div class="grid grid-cols-3 gap-4">
                            <div>
                                <TextInput id="task-num-easy" type="number" label="Easy" bind:value={form.numEasy} />
                            </div>
                            <div>
                                <TextInput
                                    id="task-num-medium"
                                    type="number"
                                    label="Medium"
                                    bind:value={form.numMedium}
                                />
                            </div>
                            <div>
                                <TextInput id="task-num-hard" type="number" label="Hard" bind:value={form.numHard} />
                            </div>
                        </div>
                        {#if !compositionValid}
                            <p class="text-xs text-error mt-1.5">At least one question per attempt is required.</p>
                        {/if}
                        <p class="text-xs text-on-surface-variant mt-2">
                            The pool must contain at least (count × max attempts) questions per difficulty.
                        </p>
                    </div>
                {/if}

                <div class="flex justify-end gap-3 pt-2">
                    <Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
                    <Button type="submit" disabled={!metadataValid}>Next: Select questions</Button>
                </div>
            </form>
        {:else}
            <!-- : Stage 2 — question selection -->
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <!-- : Available pool -->
                <div>
                    <div class="flex items-center justify-between mb-3">
                        <h4 class="font-display text-sm font-semibold text-fg">Published questions</h4>
                        <button
                            type="button"
                            class="text-xs text-primary hover:underline no-underline cursor-pointer"
                            onclick={() => (showInlineQuestionForm = true)}
                        >
                            + Create question
                        </button>
                    </div>
                    <TextInput id="pool-search" placeholder="Search questions…" bind:value={poolSearch} />

                    {#if selectionLoading}
                        <div class="space-y-2 mt-3">
                            {#each Array(4) as _}
                                <div class="h-12 bg-surface-container-high rounded animate-pulse"></div>
                            {/each}
                        </div>
                    {:else}
                        <div class="mt-3 space-y-4 max-h-[52vh] overflow-y-auto pr-1">
                            {#if filteredBank.length > 0}
                                <div>
                                    <p
                                        class="text-xs font-semibold uppercase tracking-wider text-on-surface-variant mb-2"
                                    >
                                        Bank ({filteredBank.length})
                                    </p>
                                    <div class="space-y-1.5">
                                        {#each filteredBank as q (q.id)}
                                            <button
                                                type="button"
                                                class="w-full text-left flex items-start gap-2 p-2 rounded-md border transition-colors cursor-pointer {selectedIds.includes(
                                                    q.id,
                                                )
                                                    ? 'border-primary bg-primary/5'
                                                    : 'border-outline-variant hover:border-primary/50'}"
                                                onclick={() => {
                                                    const i = selectedIds.indexOf(q.id);
                                                    if (i === -1) selectedIds.push(q.id);
                                                    else selectedIds.splice(i, 1);
                                                }}
                                            >
                                                <span
                                                    class="shrink-0 mt-0.5 w-4 h-4 rounded border flex items-center justify-center {selectedIds.includes(
                                                        q.id,
                                                    )
                                                        ? 'bg-primary border-primary'
                                                        : 'border-outline-variant'}"
                                                >
                                                    {#if selectedIds.includes(q.id)}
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
                                                <span class="flex-1 min-w-0">
                                                    <span class="block text-xs text-on-surface-variant mb-0.5">
                                                        <span
                                                            class="font-semibold px-1.5 py-0.5 rounded-full {DIFFICULTY_STYLES[
                                                                q.difficulty
                                                            ]}">{q.difficulty}</span
                                                        >
                                                        · {q.maxMarks ?? "—"} marks
                                                    </span>
                                                    <span class="block text-sm text-on-surface line-clamp-1"
                                                        >{q.text}</span
                                                    >
                                                </span>
                                            </button>
                                        {/each}
                                    </div>
                                </div>
                            {/if}

                            {#if sessions.length > 0}
                                <div>
                                    <p
                                        class="text-xs font-semibold uppercase tracking-wider text-on-surface-variant mb-2"
                                    >
                                        AI sessions ({sessions.length})
                                    </p>
                                    <div class="space-y-2">
                                        {#each sessions as session (session.id)}
                                            {@const sqs = sessionQuestions.filter(
                                                q => q.generatedSessionId === session.id,
                                            )}
                                            {@const allSelected =
                                                sqs.length > 0 && sqs.every(q => selectedIds.includes(q.id))}
                                            <div class="rounded-md border border-outline-variant p-3">
                                                <div class="flex items-start justify-between gap-2 mb-2">
                                                    <div class="min-w-0">
                                                        <p class="text-sm font-medium text-fg truncate">
                                                            {session.title ??
                                                                new Date(session.createdAt).toLocaleString()}
                                                        </p>
                                                        <p class="text-xs text-on-surface-variant">
                                                            {sqs.length} published ·
                                                            <span class="text-primary">{session.numEasy}</span> /
                                                            <span class="text-tertiary">{session.numMedium}</span> /
                                                            <span class="text-error">{session.numHard}</span>
                                                            {#if session.tags.length}· {session.tags
                                                                    .map(
                                                                        (id: string) =>
                                                                            tags.find(t => t.id === id)?.name ?? "—",
                                                                    )
                                                                    .join(", ")}{/if}
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        class="shrink-0 text-xs text-primary hover:underline no-underline cursor-pointer"
                                                        onclick={() => {
                                                            if (allSelected) {
                                                                const ids = new Set(sqs.map(q => q.id));
                                                                selectedIds = selectedIds.filter(id => !ids.has(id));
                                                            } else {
                                                                const missing = sqs
                                                                    .map(q => q.id)
                                                                    .filter(id => !selectedIds.includes(id));
                                                                selectedIds = [...selectedIds, ...missing];
                                                            }
                                                        }}
                                                    >
                                                        {allSelected ? "Remove all" : "Add all"}
                                                    </button>
                                                </div>
                                                {#if sqs.length > 0}
                                                    <div class="space-y-1">
                                                        {#each sqs as q (q.id)}
                                                            <button
                                                                type="button"
                                                                class="w-full text-left flex items-start gap-2 p-1.5 rounded transition-colors cursor-pointer {selectedIds.includes(
                                                                    q.id,
                                                                )
                                                                    ? 'bg-primary/5'
                                                                    : 'hover:bg-surface-container-high/50'}"
                                                                onclick={() => {
                                                                    const i = selectedIds.indexOf(q.id);
                                                                    if (i === -1) selectedIds.push(q.id);
                                                                    else selectedIds.splice(i, 1);
                                                                }}
                                                            >
                                                                <span
                                                                    class="shrink-0 mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center {selectedIds.includes(
                                                                        q.id,
                                                                    )
                                                                        ? 'bg-primary border-primary'
                                                                        : 'border-outline-variant'}"
                                                                >
                                                                    {#if selectedIds.includes(q.id)}
                                                                        <svg
                                                                            width="9"
                                                                            height="9"
                                                                            viewBox="0 0 24 24"
                                                                            fill="none"
                                                                            stroke="white"
                                                                            stroke-width="3"
                                                                        >
                                                                            <polyline points="20 6 9 17 4 12" />
                                                                        </svg>
                                                                    {/if}
                                                                </span>
                                                                <span class="flex-1 min-w-0">
                                                                    <span class="block text-xs text-on-surface-variant">
                                                                        <span
                                                                            class="font-semibold px-1.5 py-0.5 rounded-full {DIFFICULTY_STYLES[
                                                                                q.difficulty
                                                                            ]}">{q.difficulty}</span
                                                                        >
                                                                        · {q.maxMarks ?? "—"} marks
                                                                    </span>
                                                                    <span
                                                                        class="block text-sm text-on-surface line-clamp-1"
                                                                        >{q.text}</span
                                                                    >
                                                                </span>
                                                            </button>
                                                        {/each}
                                                    </div>
                                                {:else}
                                                    <p class="text-xs text-on-surface-variant">
                                                        No published questions in this session.
                                                    </p>
                                                {/if}
                                            </div>
                                        {/each}
                                    </div>
                                </div>
                            {/if}

                            {#if filteredBank.length === 0 && sessions.length === 0}
                                <p class="text-xs text-on-surface-variant">
                                    No published questions available. Publish bank questions or AI sessions first.
                                </p>
                            {/if}
                        </div>
                    {/if}
                </div>

                <!-- : Selected questions + breakdown -->
                <div>
                    <div class="flex items-center justify-between mb-3">
                        <h4 class="font-display text-sm font-semibold text-fg">
                            Selected ({breakdown.total})
                        </h4>
                    </div>
                    <div class="flex flex-wrap items-center gap-2 mb-3 text-xs">
                        <span class="px-2 py-0.5 rounded-full {DIFFICULTY_STYLES.Beginner}">{breakdown.easy} easy</span>
                        <span class="px-2 py-0.5 rounded-full {DIFFICULTY_STYLES.Intermediate}"
                            >{breakdown.medium} medium</span
                        >
                        <span class="px-2 py-0.5 rounded-full {DIFFICULTY_STYLES.Advanced}">{breakdown.hard} hard</span>
                    </div>

                    {#if isRandomized && !poolCoverage.ok}
                        <div
                            class="mb-3 rounded-md px-4 py-3 text-xs leading-relaxed bg-error-container text-on-error-container"
                            role="status"
                        >
                            Pool may not cover all attempts: {poolCoverage.gaps.join("; ")}.
                        </div>
                    {/if}

                    {#if !selectionValid}
                        <p class="text-xs text-error mb-3">Select at least one question.</p>
                    {/if}

                    {#if selectedQuestions.length === 0}
                        <p class="text-sm text-on-surface-variant">No questions selected yet.</p>
                    {:else}
                        <div class="space-y-1.5 max-h-[52vh] overflow-y-auto pr-1">
                            {#each selectedQuestions as q, i (q.id)}
                                <div
                                    class="flex items-start gap-2 p-2 rounded-md border border-outline-variant bg-surface-container-low/40"
                                >
                                    <span
                                        class="shrink-0 text-xs font-bold text-on-surface-variant w-5 text-right pt-0.5"
                                        >{i + 1}</span
                                    >
                                    <div class="flex-1 min-w-0">
                                        <p class="text-xs text-on-surface-variant mb-0.5">
                                            <span
                                                class="font-semibold px-1.5 py-0.5 rounded-full {DIFFICULTY_STYLES[
                                                    q.difficulty
                                                ]}">{q.difficulty}</span
                                            >
                                            · {q.type} · {q.maxMarks ?? "—"} marks
                                        </p>
                                        <p class="text-sm text-on-surface line-clamp-1">{q.text}</p>
                                    </div>
                                    <div class="shrink-0 flex flex-col gap-0.5">
                                        <button
                                            type="button"
                                            class="text-on-surface-variant hover:text-primary cursor-pointer p-0.5 disabled:opacity-30"
                                            onclick={() => {
                                                const t = i - 1;
                                                if (t >= 0) {
                                                    const tmp = selectedIds[i];
                                                    selectedIds[i] = selectedIds[t];
                                                    selectedIds[t] = tmp;
                                                }
                                            }}
                                            disabled={i === 0}
                                            aria-label="Move up"
                                        >
                                            <svg
                                                width="14"
                                                height="14"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                stroke-width="2"
                                            >
                                                <polyline points="18 15 12 9 6 15" />
                                            </svg>
                                        </button>
                                        <button
                                            type="button"
                                            class="text-on-surface-variant hover:text-primary cursor-pointer p-0.5 disabled:opacity-30"
                                            onclick={() => {
                                                const t = i + 1;
                                                if (t < selectedIds.length) {
                                                    const tmp = selectedIds[i];
                                                    selectedIds[i] = selectedIds[t];
                                                    selectedIds[t] = tmp;
                                                }
                                            }}
                                            disabled={i === selectedQuestions.length - 1}
                                            aria-label="Move down"
                                        >
                                            <svg
                                                width="14"
                                                height="14"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                stroke-width="2"
                                            >
                                                <polyline points="6 9 12 15 18 9" />
                                            </svg>
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        class="shrink-0 text-on-surface-variant hover:text-error cursor-pointer p-0.5"
                                        onclick={() => selectedIds.splice(selectedIds.indexOf(q.id), 1)}
                                        aria-label="Remove"
                                    >
                                        <svg
                                            width="14"
                                            height="14"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            stroke-width="2"
                                        >
                                            <path d="M18 6 6 18M6 6l12 12" />
                                        </svg>
                                    </button>
                                </div>
                            {/each}
                        </div>
                    {/if}
                </div>
            </div>

            <div class="flex justify-between gap-3 pt-6 mt-4 border-t border-outline-variant">
                <Button type="button" variant="ghost" onclick={() => (stage = 1)}>← Back</Button>
                <Button type="button" onclick={handleSubmit} disabled={submitting || !metadataValid || !selectionValid}>
                    {submitting ? "Saving…" : mode === "create" ? "Create Task" : "Save Changes"}
                </Button>
            </div>
        {/if}
    </div>
</div>

{#if showInlineQuestionForm}
    <InlineQuestionForm
        mode="create"
        {processId}
        onClose={() => (showInlineQuestionForm = false)}
        onSaved={async () => {
            await fetchSelectionData();
        }}
    />
{/if}
