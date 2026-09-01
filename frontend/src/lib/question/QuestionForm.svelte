<script lang="ts">
    import { difficultyLevelValues, publishStatusValues, questionTypeValues } from "@lms/shared/enums";
    import type { QuestionSchema } from "@lms/shared/spec/question.spec";
    import { untrack } from "svelte";
    import type { z } from "zod";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    type Question = z.infer<typeof QuestionSchema>;
    type QuestionType = (typeof questionTypeValues)[number];
    type Difficulty = (typeof difficultyLevelValues)[number];
    type Status = (typeof publishStatusValues)[number];

    type OptionDraft = { text: string; isCorrect: boolean };

    type Props = {
        mode: "create" | "edit";
        question?: Question;
        processId: string;
        onClose: () => void;
        onSaved: () => Promise<void>;
    };

    let { mode, question, processId, onClose, onSaved }: Props = $props();

    // Form input fields
    let form = $state({
        text: "",
        type: "" as QuestionType | "",
        allowMultiple: false,
        difficulty: "" as Difficulty | "",
        maxMarks: "",
        correctAnswerNote: "",
        subjectiveGuideline: "",
        status: "Draft" as Status,
    });
    let formOptions = $state<OptionDraft[]>([{ text: "", isCorrect: false }]);

    // Per-field validity flags, synced from TextInput via bind:invalid
    let invalid = $state({ maxMarks: false });

    // Cross-field / transient errors not owned by a single TextInput
    let textError = $state<string | null>(null);
    let typeError = $state<string | null>(null);
    let difficultyError = $state<string | null>(null);
    let optionsError = $state<string | null>(null);

    let submitting = $state(false);

    // Per-field zod mini schemas
    const maxMarksSchema = zMini
        .string()
        .check(zMini.refine(v => !v || (!isNaN(Number(v)) && Number(v) >= 1), "Marks must be a positive integer."));

    // Whether the question being edited is still a Draft (create mode is always a draft). In edit mode on a non-draft question, structural fields are locked because changing them would invalidate existing attempts.
    const isDraft = $derived(mode === "edit" && question ? question.status === "Draft" : true);
    const fieldLock = $derived(mode === "edit" && !isDraft);

    // Cross-field: Objective questions need ≥2 non-empty options with at least one marked correct
    const optionsValid = $derived.by(() => {
        if (form.type !== "Objective") return true;
        const valid = formOptions.filter(o => o.text.trim());
        if (valid.length < 2) return false;
        return valid.some(o => o.isCorrect);
    });
    const optionsErrorMessage = $derived.by(() => {
        if (form.type !== "Objective") return null;
        const valid = formOptions.filter(o => o.text.trim());
        if (valid.length < 2) return "At least two options are required.";
        if (!valid.some(o => o.isCorrect)) return "Mark the correct option.";
        return null;
    });

    // Submit gate
    const formValid = $derived(
        form.text.trim() !== "" &&
            form.type !== "" &&
            form.difficulty !== "" &&
            form.maxMarks !== "" &&
            !invalid.maxMarks &&
            optionsValid,
    );

    // Handle the multi-correct toggle being flipped off: collapse to a single correct option (the first marked one)
    function onAllowMultipleChange(checked: boolean) {
        form.allowMultiple = checked;
        if (!checked) {
            const firstCorrect = formOptions.findIndex(o => o.isCorrect);
            if (firstCorrect >= 0) {
                for (let i = 0; i < formOptions.length; i++) {
                    formOptions[i].isCorrect = i === firstCorrect;
                }
            }
        }
    }

    // Toggle the correct flag on an option; under single-correct mode only one option can be marked correct at a time
    function toggleCorrect(index: number) {
        if (form.allowMultiple) {
            formOptions[index].isCorrect = !formOptions[index].isCorrect;
        } else {
            for (let i = 0; i < formOptions.length; i++) {
                formOptions[i].isCorrect = i === index;
            }
        }
    }

    // Check the question text against the API for uniqueness within this process (create mode only); treats API failure as "available" to avoid blocking the user
    async function checkTextAvailability(): Promise<boolean> {
        if (!form.text.trim()) return true;
        const res = await client.question.checkTitle.$get({
            param: { process_id: processId },
            query: { title: form.text.trim() },
        });
        if (res.status === 200) return res.data.available;
        return true;
    }

    // Create or update the question; in create mode verifies text uniqueness first and strips subjective options before sending
    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!formValid) return;
        if (form.type === "Subjective") formOptions = [];

        submitting = true;
        try {
            if (mode === "create") {
                const available = await checkTextAvailability();
                if (!available) {
                    textError = "This question text is already taken.";
                    submitting = false;
                    return;
                }
            }

            const cleanOptions =
                form.type === "Objective"
                    ? formOptions.filter(o => o.text.trim()).map(o => ({ text: o.text.trim(), isCorrect: o.isCorrect }))
                    : undefined;

            if (mode === "create") {
                if (!form.type || !form.difficulty) return;
                const res = await client.question.create.$post({
                    json: {
                        text: form.text.trim(),
                        type: form.type,
                        processId,
                        allowMultiple: form.allowMultiple,
                        difficulty: form.difficulty,
                        correctAnswerNote: form.correctAnswerNote.trim() || null,
                        subjectiveGuideline: form.subjectiveGuideline.trim() || null,
                        maxMarks: Number(form.maxMarks),
                        options: cleanOptions,
                    },
                });
                if (res.status === 201) {
                    toast.success({ description: "Question created." });
                    onClose();
                    await onSaved();
                } else {
                    toast.error({
                        description: (res.data as { message?: string })?.message ?? "Failed to create question.",
                    });
                }
            } else {
                if (!question) return;
                const basePayload = {
                    text: form.text.trim(),
                    difficulty: form.difficulty || undefined,
                    correctAnswerNote: form.correctAnswerNote.trim() || null,
                    subjectiveGuideline: form.subjectiveGuideline.trim() || null,
                    maxMarks: form.maxMarks ? Number(form.maxMarks) : undefined,
                    status: form.status,
                };
                const res = await client.question.update.$patch({
                    param: { question_id: question.id },
                    json: fieldLock
                        ? basePayload
                        : {
                              ...basePayload,
                              allowMultiple: form.allowMultiple,
                              ...(form.type ? { type: form.type, options: cleanOptions ?? [] } : {}),
                          },
                });
                if (res.status === 200) {
                    toast.success({ description: "Question updated." });
                    onClose();
                    await onSaved();
                } else if (res.status === 404) {
                    toast.error({ description: res.data.message ?? "Question not found." });
                } else {
                    toast.error({
                        description: (res.data as { message?: string })?.message ?? "Failed to update question.",
                    });
                }
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            submitting = false;
        }
    }

    // Initialise from the question prop (edit) or defaults (create) on mount — parent owns the {#if}.
    untrack(() => {
        if (mode === "edit" && question) {
            const q = question;
            form.text = q.text;
            form.type = q.type;
            form.allowMultiple = q.allowMultiple;
            form.difficulty = q.difficulty;
            form.maxMarks = q.maxMarks?.toString() ?? "";
            form.correctAnswerNote = q.correctAnswerNote ?? "";
            form.subjectiveGuideline = q.subjectiveGuideline ?? "";
            form.status = q.status;
            formOptions = q.options.length
                ? q.options.map(o => ({ text: o.text, isCorrect: o.isCorrect }))
                : [{ text: "", isCorrect: false }];
        }
    });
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
        class="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
        onclick={e => e.stopPropagation()}
        onkeydown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby={mode === "create" ? "create-question-title" : "edit-question-title"}
        tabindex="-1"
    >
        <div class="flex items-center justify-between mb-6">
            <h3
                id={mode === "create" ? "create-question-title" : "edit-question-title"}
                class="font-display text-lg font-bold text-fg"
            >
                {mode === "create" ? "Create Question" : "Edit Question"}
            </h3>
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
                This question is {question?.status}. Only difficulty, marks, the answer note, and status can be changed.
            </div>
        {/if}

        <form class="space-y-4" onsubmit={handleSubmit}>
            <div>
                <label for="question-text" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    Question Text
                </label>
                <textarea
                    id="question-text"
                    class="w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100 min-h-[80px] resize-y"
                    placeholder="Write the question prompt"
                    bind:value={form.text}
                    disabled={fieldLock}
                ></textarea>
                {#if !form.text.trim()}
                    <p class="text-xs text-error mt-1.5">Question text is required.</p>
                {:else if textError}
                    <p class="text-xs text-error mt-1.5">{textError}</p>
                {/if}
            </div>

            <div class="grid grid-cols-2 gap-4">
                <div>
                    <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Type</span>
                    <select
                        id="question-type"
                        class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 focus:outline-2 focus:outline-primary disabled:opacity-60 disabled:cursor-not-allowed"
                        bind:value={form.type}
                        disabled={fieldLock}
                    >
                        <option value="" disabled>Select a type</option>
                        {#each questionTypeValues as t}
                            <option value={t}>{t}</option>
                        {/each}
                    </select>
                    {#if !form.type}
                        <p class="text-xs text-error mt-1.5">Type is required.</p>
                    {/if}
                </div>

                <div>
                    <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Difficulty</span>
                    <select
                        id="question-difficulty"
                        class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 focus:outline-2 focus:outline-primary"
                        bind:value={form.difficulty}
                    >
                        <option value="" disabled>Select a difficulty</option>
                        {#each difficultyLevelValues as d}
                            <option value={d}>{d}</option>
                        {/each}
                    </select>
                    {#if !form.difficulty}
                        <p class="text-xs text-error mt-1.5">Difficulty is required.</p>
                    {/if}
                </div>
            </div>

            <div class="grid grid-cols-2 gap-4">
                <div>
                    <TextInput
                        id="question-marks"
                        type="number"
                        label="Max Marks"
                        placeholder="e.g. 5"
                        bind:value={form.maxMarks}
                        schema={maxMarksSchema}
                        bind:invalid={invalid.maxMarks}
                    />
                </div>
                {#if mode === "edit"}
                    <div>
                        <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Status</span>
                        <select
                            id="question-status"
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

            {#if form.type === "Objective"}
                <div>
                    <div class="flex items-center justify-between mb-2">
                        <span class="block text-sm font-semibold text-on-surface-variant">Answer Options</span>
                        <label class="inline-flex items-center gap-2 text-xs text-on-surface-variant cursor-pointer">
                            <input
                                type="checkbox"
                                class="accent-primary"
                                bind:checked={form.allowMultiple}
                                disabled={fieldLock}
                                onchange={e => onAllowMultipleChange((e.target as HTMLInputElement).checked)}
                            />
                            Allow multiple correct
                        </label>
                    </div>
                    <div class="space-y-2">
                        {#each formOptions as opt, i (i)}
                            <div class="flex items-center gap-2">
                                <button
                                    type="button"
                                    class="shrink-0 w-6 h-6 rounded-full border-2 cursor-pointer flex items-center justify-center transition-[border-color,background-color] {opt.isCorrect
                                        ? 'border-primary bg-primary'
                                        : 'border-outline-variant hover:border-primary'}"
                                    onclick={() => toggleCorrect(i)}
                                    disabled={fieldLock}
                                    aria-label={opt.isCorrect ? "Marked correct" : "Mark as correct"}
                                >
                                    {#if opt.isCorrect}
                                        <svg
                                            width="12"
                                            height="12"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="white"
                                            stroke-width="3"
                                        >
                                            <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                    {/if}
                                </button>
                                <input
                                    class="flex-1 h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary disabled:opacity-60 disabled:cursor-not-allowed"
                                    placeholder={"Option " + (i + 1)}
                                    bind:value={opt.text}
                                    disabled={fieldLock}
                                />
                                {#if !fieldLock}
                                    <button
                                        type="button"
                                        class="shrink-0 text-on-surface-variant hover:text-error cursor-pointer p-1"
                                        onclick={() => {
                                            formOptions.splice(i, 1);
                                            if (formOptions.length === 0)
                                                formOptions.push({ text: "", isCorrect: false });
                                        }}
                                        aria-label="Remove option"
                                    >
                                        <svg
                                            width="16"
                                            height="16"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            stroke-width="2"
                                        >
                                            <path d="M18 6 6 18M6 6l12 12" />
                                        </svg>
                                    </button>
                                {/if}
                            </div>
                        {/each}
                    </div>
                    {#if !fieldLock}
                        <button
                            type="button"
                            class="mt-2 text-sm text-primary hover:underline no-underline cursor-pointer"
                            onclick={() => formOptions.push({ text: "", isCorrect: false })}
                        >
                            + Add option
                        </button>
                    {/if}
                    {#if optionsErrorMessage}
                        <p class="text-xs text-error mt-1.5">{optionsErrorMessage}</p>
                    {/if}
                </div>
            {:else if form.type === "Subjective"}
                <div>
                    <label for="question-guideline" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                        Grading Guideline
                    </label>
                    <textarea
                        id="question-guideline"
                        class="w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100 min-h-[64px] resize-y"
                        placeholder="What should the answer cover for full marks?"
                        bind:value={form.subjectiveGuideline}
                    ></textarea>
                </div>
            {/if}

            <div>
                <label for="question-note" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    Correct Answer Note
                </label>
                <textarea
                    id="question-note"
                    class="w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100 min-h-[64px] resize-y"
                    placeholder="Explanation shown after answering"
                    bind:value={form.correctAnswerNote}
                ></textarea>
            </div>

            <div class="flex justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
                <Button type="submit" disabled={submitting || !formValid}>
                    {submitting ? "Saving…" : mode === "create" ? "Create Question" : "Save Changes"}
                </Button>
            </div>
        </form>
    </div>
</div>
