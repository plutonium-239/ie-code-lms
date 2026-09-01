<script lang="ts">
    import { assignmentTypeValues } from "@lms/shared/enums";
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { TaskSchema } from "@lms/shared/spec/task.spec";
    import type { UserScopedToProcessSchema } from "@lms/shared/spec/user.spec";
    import { untrack } from "svelte";
    import type { z } from "zod";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import PopoverPanel from "@/lib/components/PopoverPanel.svelte";
    import SegmentedControl from "@/lib/components/SegmentedControl.svelte";
    import SegmentedControlOption from "@/lib/components/SegmentedControlOption.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    type Content = z.infer<typeof ContentSchema>;
    type Task = z.infer<typeof TaskSchema>;
    type User = z.infer<typeof UserScopedToProcessSchema>;
    type AssignmentType = (typeof assignmentTypeValues)[number];

    type Props = { processId: string; onClose: () => void; onSaved: () => Promise<void> };

    let { processId, onClose, onSaved }: Props = $props();

    // Form values
    let form = $state({
        type: "Content" as AssignmentType,
        title: "",
        dueDate: "",
        maxAttempts: "",
        passingPercentage: "",
        isPractice: false,
    });
    // The picked content/task id (only one applies, per type)
    let refId = $state<string | null>(null);

    // Selected trainee ids (mutated in place)
    let selectedIds = $state<string[]>([]);

    // Per-field validity flags
    let invalid = $state({ maxAttempts: false, passingPercentage: false });

    let submitting = $state(false);

    // Pools for the ref picker + assignee list
    let publishedContent = $state<Content[]>([]);
    let publishedTasks = $state<Task[]>([]);
    let users = $state<User[]>([]);
    let loadingPools = $state(false);

    // Picker dropdown open state (single picker for the ref)
    let pickerOpen = $state(false);
    // The picker input; anchors the popover and is where the focusout close logic originates
    let refInputEl = $state<HTMLInputElement | undefined>();
    // Search string inside the picker
    let refSearch = $state("");
    // Search string for the assignee list
    let userSearch = $state("");

    // Per-field zod mini schemas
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

    // Filtered picker options for the current type + search
    const refOptions = $derived.by(() => {
        const pool =
            form.type === "Content"
                ? publishedContent.map(c => ({ id: c.id, title: c.title }))
                : publishedTasks.map(t => ({ id: t.id, title: t.title }));
        const q = refSearch.trim().toLowerCase();
        return q ? pool.filter(p => p.title.toLowerCase().includes(q)) : pool;
    });

    // The display title of the currently picked ref, or null
    const selectedRefTitle = $derived.by(() => {
        if (!refId) return null;
        if (form.type === "Content") return publishedContent.find(c => c.id === refId)?.title ?? null;
        return publishedTasks.find(t => t.id === refId)?.title ?? null;
    });

    // Filtered user list for the assignee picker
    const filteredUsers = $derived.by(() => {
        const q = userSearch.trim().toLowerCase();
        if (!q) return users;
        return users.filter(
            u =>
                u.name.toLowerCase().includes(q) ||
                (u.email ?? "").toLowerCase().includes(q) ||
                u.empId.toLowerCase().includes(q),
        );
    });

    // Cross-field validity: a ref must be picked + at least one assignee + due date set
    const refValid = $derived(refId !== null);
    const assigneeValid = $derived(selectedIds.length > 0);
    const dueDateValid = $derived(form.dueDate !== "");

    // Submit gate: Task requires maxAttempts + passingPercentage; Content does not.
    const taskFieldsValid = $derived(
        form.type !== "Task" ||
            (form.maxAttempts !== "" &&
                form.passingPercentage !== "" &&
                !invalid.maxAttempts &&
                !invalid.passingPercentage),
    );
    const formValid = $derived(refValid && assigneeValid && dueDateValid && taskFieldsValid);

    // Load published content, published tasks, and process users in parallel; failure is non-critical (pools stay empty)
    async function fetchPools() {
        loadingPools = true;
        try {
            const [contentRes, taskRes, usersRes] = await Promise.all([
                client.content.process.$get({
                    param: { process_id: processId },
                    query: { status: "Published", limit: 9999 },
                }),
                client.task.process.$get({
                    param: { process_id: processId },
                    query: { status: "Published", limit: 9999 },
                }),
                client.user.process.$get({ param: { process_id: processId }, query: { limit: 9999 } }),
            ]);
            if (contentRes.status === 200) publishedContent = contentRes.data as Content[];
            if (taskRes.status === 200) publishedTasks = taskRes.data as Task[];
            if (usersRes.status === 200) users = (usersRes.data as User[]).filter(u => u.role === "Trainee");
        } catch {
            // Non-critical — pools stay empty
        } finally {
            loadingPools = false;
        }
    }

    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!formValid || !refId) return;
        submitting = true;
        try {
            const res = await client.assignment.create.$post({
                json: {
                    processId,
                    dueDate: new Date(form.dueDate).toISOString(),
                    traineeIds: selectedIds,
                    ...(form.type === "Content"
                        ? {
                              type: "Content" as const,
                              contentId: refId,
                              ...(form.title.trim() ? { title: form.title.trim() } : {}),
                          }
                        : {
                              type: "Task" as const,
                              taskId: refId,
                              maxAttempts: Number(form.maxAttempts),
                              passingPercentage: Number(form.passingPercentage),
                              isPractice: form.isPractice,
                              ...(form.title.trim() ? { title: form.title.trim() } : {}),
                          }),
                },
            });
            if (res.status === 201) {
                toast.success({
                    description: `Assigned to ${selectedIds.length} trainee${selectedIds.length === 1 ? "" : "s"}.`,
                });
                onClose();
                await onSaved();
            } else {
                toast.error({
                    description: (res.data as { message?: string })?.message ?? "Failed to create assignments.",
                });
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            submitting = false;
        }
    }

    // On mount: load pools. Parent owns the {#if}.
    untrack(() => {
        void fetchPools();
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
        class="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
        onclick={e => e.stopPropagation()}
        onkeydown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby="assign-work-title"
        tabindex="-1"
    >
        <div class="flex items-center justify-between mb-6">
            <h3 id="assign-work-title" class="font-display text-lg font-bold text-fg">Assign Work</h3>
            <button class="text-on-surface-variant hover:text-fg cursor-pointer" onclick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>

        <form class="space-y-4" onsubmit={handleSubmit}>
            <!-- : Type selector -->
            <div>
                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Type</span>
                <SegmentedControl bind:value={form.type} ariaLabel="Assignment type">
                    {#each assignmentTypeValues as t}
                        <SegmentedControlOption value={t} label={t} />
                    {/each}
                </SegmentedControl>
            </div>

            <!-- : Content/Task picker -->
            <div>
                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    {form.type === "Content" ? "Content" : "Task"}
                </span>
                {#if selectedRefTitle}
                    <button
                        type="button"
                        class="w-full text-left text-sm text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md px-3 py-2 hover:border-primary"
                        onclick={() => {
                            refId = null;
                            refSearch = "";
                            pickerOpen = true;
                        }}
                    >
                        {selectedRefTitle}
                        <span class="text-xs text-on-surface-variant ml-2">· change</span>
                    </button>
                {:else}
                    <div>
                        <input
                            type="search"
                            class="w-full h-9 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary"
                            placeholder={"Search published " + (form.type === "Content" ? "content" : "tasks") + "…"}
                            bind:value={refSearch}
                            bind:this={refInputEl}
                            onfocus={() => (pickerOpen = true)}
                        />
                        <PopoverPanel
                            open={pickerOpen}
                            source={refInputEl}
                            onDismiss={() => (pickerOpen = false)}
                            class="mt-1 max-h-48 overflow-y-auto bg-surface-container-lowest border border-outline-variant rounded-md shadow-lg"
                        >
                            {#if loadingPools}
                                <p class="px-3 py-2 text-xs text-on-surface-variant">Loading…</p>
                            {:else if refOptions.length === 0}
                                <p class="px-3 py-2 text-xs text-on-surface-variant">No matches.</p>
                            {:else}
                                {#each refOptions as opt (opt.id)}
                                    <button
                                        type="button"
                                        class="block w-full text-left px-3 py-2 text-sm text-on-surface hover:bg-surface-container-high cursor-pointer"
                                        onclick={() => {
                                            refId = opt.id;
                                            refSearch = "";
                                            pickerOpen = false;
                                        }}
                                    >
                                        {opt.title}
                                    </button>
                                {/each}
                            {/if}
                        </PopoverPanel>
                    </div>
                {/if}
                {#if !refValid}
                    <p class="text-xs text-error mt-1.5">
                        Select a {form.type === "Content" ? "content item" : "task"}.
                    </p>
                {/if}
            </div>

            <!-- : Optional title -->
            <div>
                <TextInput
                    id="assignment-title"
                    label="Title (optional)"
                    placeholder="Defaults to the content/task title"
                    bind:value={form.title}
                />
            </div>

            <!-- : Due date + numeric options -->
            <div class="grid grid-cols-3 gap-4">
                <div>
                    <label for="assignment-due" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                        Due date<span class="text-error ml-0.5">*</span>
                    </label>
                    <input
                        id="assignment-due"
                        type="datetime-local"
                        class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 focus:outline-2 focus:outline-primary"
                        bind:value={form.dueDate}
                    />
                    {#if !dueDateValid}
                        <p class="text-xs text-error mt-1.5">Due date is required.</p>
                    {/if}
                </div>
                {#if form.type === "Task"}
                    <div>
                        <TextInput
                            id="assignment-attempts"
                            type="number"
                            label="Max attempts"
                            placeholder="e.g. 3"
                            bind:value={form.maxAttempts}
                            schema={maxAttemptsSchema}
                            bind:invalid={invalid.maxAttempts}
                        />
                    </div>
                    <div>
                        <TextInput
                            id="assignment-passing"
                            type="number"
                            label="Passing %"
                            placeholder="e.g. 70"
                            bind:value={form.passingPercentage}
                            schema={passingPercentageSchema}
                            bind:invalid={invalid.passingPercentage}
                        />
                    </div>
                {/if}
            </div>

            <!-- : Practice toggle (Task only) -->
            {#if form.type === "Task"}
                <label class="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" class="accent-primary" bind:checked={form.isPractice} />
                    <span class="text-sm text-on-surface-variant">Practice mode (trainees see correct answers)</span>
                </label>
            {/if}

            <!-- : Assignee picker -->
            <div>
                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    Assign to ({selectedIds.length} selected)
                </span>
                <TextInput
                    id="assignee-search"
                    placeholder="Search trainees by name, email, or emp ID…"
                    bind:value={userSearch}
                />
                {#if loadingPools}
                    <div class="mt-2 space-y-1.5">
                        {#each Array(3) as _}
                            <div class="h-9 bg-surface-container-high rounded animate-pulse"></div>
                        {/each}
                    </div>
                {:else if filteredUsers.length === 0}
                    <p class="text-xs text-on-surface-variant mt-2">
                        {users.length === 0 ? "No trainees in this process." : "No trainees match your search."}
                    </p>
                {:else}
                    <div
                        class="mt-2 max-h-48 overflow-y-auto border border-outline-variant rounded-md divide-y divide-outline-variant"
                    >
                        {#each filteredUsers as u (u.id)}
                            <label
                                class="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-surface-container-high"
                            >
                                <input
                                    type="checkbox"
                                    class="accent-primary"
                                    checked={selectedIds.includes(u.id)}
                                    onchange={() => {
                                        const i = selectedIds.indexOf(u.id);
                                        if (i === -1) selectedIds.push(u.id);
                                        else selectedIds.splice(i, 1);
                                    }}
                                />
                                <span class="flex-1 min-w-0">
                                    <span class="block text-sm text-on-surface truncate">{u.name}</span>
                                    <span class="block text-xs text-on-surface-variant truncate"
                                        >{u.empId} · {u.email ?? "—"}</span
                                    >
                                </span>
                            </label>
                        {/each}
                    </div>
                {/if}
                {#if !assigneeValid}
                    <p class="text-xs text-error mt-1.5">Select at least one trainee.</p>
                {/if}
            </div>

            <div class="flex justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
                <Button type="submit" disabled={submitting || !formValid}>
                    {submitting
                        ? "Assigning…"
                        : `Assign to ${selectedIds.length || ""} trainee${selectedIds.length === 1 ? "" : "s"}`.trim()}
                </Button>
            </div>
        </form>
    </div>
</div>
