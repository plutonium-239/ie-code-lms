<script lang="ts">
    import { publishStatusValues, taskTypeValues } from "@lms/shared/enums";
    import type { TaskSchema } from "@lms/shared/spec/task.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import FilterPills from "@/lib/components/FilterPills.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import Pagination from "@/lib/components/Pagination.svelte";
    import SearchInput from "@/lib/components/SearchInput.svelte";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import TaskForm from "@/lib/task/TaskForm.svelte";
    import TaskPreview from "@/lib/task/TaskPreview.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { statusValue } from "@/utils";

    type Task = z.infer<typeof TaskSchema>;
    type TaskType = (typeof taskTypeValues)[number];
    type Status = (typeof publishStatusValues)[number];

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    const PAGE_SIZE = 20;

    let items = $state<Task[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let actioningId = $state<string | null>(null);

    let searchValue = $state("");
    let activeType = $state("all");
    let activeStatus = $state("all");
    let page = $state(1);

    let showCreateForm = $state(false);
    let editingTask = $state<Task | null>(null);
    let previewingTask = $state<Task | null>(null);

    // Debounced search — the fetch $effect watches debouncedSearch, but the debounce itself is event-driven (onSearch)
    let debouncedSearch = $state("");
    let searchTimer: ReturnType<typeof setTimeout> | undefined;

    const typeFilters = [{ value: "all", label: "All" }, ...taskTypeValues.map(v => ({ value: v, label: v }))];
    const statusFilters = [{ value: "all", label: "All" }, ...publishStatusValues.map(v => ({ value: v, label: v }))];

    const DIFFICULTY_TINT: Record<string, string> = {
        Beginner: "text-primary",
        Intermediate: "text-tertiary",
        Advanced: "text-error",
    };

    $effect(() => {
        void fetchTasks();
    });

    async function fetchTasks() {
        loading = true;
        loadError = null;
        try {
            const res = await client.task.process.$get({
                param: { process_id: process.id },
                query: {
                    page,
                    limit: PAGE_SIZE,
                    ...(debouncedSearch.trim() && { query: debouncedSearch.trim() }),
                    ...(activeType !== "all" && { type: activeType as TaskType }),
                    ...(activeStatus !== "all" && { status: activeStatus as Status }),
                },
            });
            if (res.status === 200) items = res.data as Task[];
            else loadError = "Failed to load tasks.";
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    function isRandomized(t: Task): boolean {
        return t.type === "Randomized Quiz";
    }

    async function changeStatus(t: Task, status: Status) {
        actioningId = t.id;
        try {
            const res = await client.task.update.$patch({ param: { task_id: t.id }, json: { status } });
            if (res.status === 200) {
                items = items.map(i => (i.id === t.id ? res.data : i));
                toast.success({ description: `Task ${status.toLowerCase()}.` });
            } else if (res.status === 404) {
                toast.error({ description: "Task not found." });
            } else {
                toast.error({ description: "Failed to update task." });
            }
        } catch {
            toast.error({ description: "Unable to reach the server." });
        } finally {
            actioningId = null;
        }
    }

    async function duplicate(t: Task) {
        actioningId = t.id;
        try {
            const res = await client.task.create.$post({
                json: {
                    title: `${t.title} (copy)`,
                    type: t.type,
                    processId: process.id,
                    description: t.description,
                    dueDate: t.dueDate,
                    maxAttempts: t.maxAttempts,
                    duration: t.duration,
                    passingPercentage: t.passingPercentage,
                    numEasy: t.numEasy,
                    numMedium: t.numMedium,
                    numHard: t.numHard,
                    questions: t.questions,
                },
            });
            if (res.status === 201) {
                await fetchTasks();
                toast.success({ description: "Task duplicated." });
            } else {
                toast.error({ description: "Failed to duplicate task." });
            }
        } catch {
            toast.error({ description: "Unable to reach the server." });
        } finally {
            actioningId = null;
        }
    }
</script>

<svelte:head>
    <title>Tasks — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <PageHeader
        title="Tasks"
        subtitle="Build quizzes and randomized assessments for {process.name}. Drafts stay hidden from trainees until published."
    />

    <div class="flex flex-wrap items-center gap-4 mb-6">
        <SearchInput
            value={searchValue}
            placeholder="Search by title or description…"
            ariaLabel="Search tasks"
            oninput={v => {
                searchValue = v;
                page = 1;
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => (debouncedSearch = v), 300);
            }}
        />
        <FilterPills
            options={typeFilters}
            active={activeType}
            label="Type"
            ariaLabel="Filter by type"
            onselect={v => {
                activeType = v;
                page = 1;
            }}
        />
        <FilterPills
            options={statusFilters}
            active={activeStatus}
            label="Status"
            ariaLabel="Filter by status"
            onselect={v => {
                activeStatus = v;
                page = 1;
            }}
        />
    </div>

    <div class="flex items-center justify-between mb-6">
        <Button onclick={() => (showCreateForm = true)}>Create Task</Button>
    </div>

    {#if loading}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {#each Array(4) as _}
                <div class="h-32 bg-surface-container rounded-md animate-pulse"></div>
            {/each}
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else if items.length === 0}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">No tasks match your filters.</p>
        </div>
    {:else}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {#each items as t (t.id)}
                <div class="bg-surface-container border border-outline-variant rounded-md p-5 flex flex-col">
                    <!-- : Card header: type + state -->
                    <div class="flex items-start justify-between gap-3 mb-3">
                        <div class="min-w-0">
                            <h3 class="font-display text-sm font-semibold text-fg truncate">{t.title}</h3>
                            <p class="text-xs text-on-surface-variant">{t.type}</p>
                        </div>
                        <StatusBadge status={statusValue(t.status)} label={t.status} />
                    </div>

                    {#if t.description}
                        <p class="text-sm text-on-surface-variant line-clamp-2 mb-3 flex-1">{t.description}</p>
                    {:else}
                        <p class="text-sm text-on-surface-variant line-clamp-2 mb-3 flex-1 italic">No description.</p>
                    {/if}

                    <!-- : Card metrics: duration / passing / question composition -->
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant mb-4">
                        {#if t.duration}<span>{t.duration} min</span>{/if}
                        {#if t.passingPercentage != null}<span>· pass {t.passingPercentage}%</span>{/if}
                        {#if t.maxAttempts}<span>· {t.maxAttempts} attempts</span>{/if}
                        {#if isRandomized(t)}
                            <span>· pool {t.questions.length}</span>
                            <span class={DIFFICULTY_TINT.Beginner}>{t.numEasy ?? 0}</span>/<span
                                class={DIFFICULTY_TINT.Intermediate}>{t.numMedium ?? 0}</span
                            >/<span class={DIFFICULTY_TINT.Advanced}>{t.numHard ?? 0}</span>
                            <span>per attempt</span>
                        {:else}
                            <span>· {t.questions.length} question{t.questions.length === 1 ? "" : "s"}</span>
                            {#if t.maxMarks != null}<span>· {t.maxMarks} marks</span>{/if}
                        {/if}
                    </div>

                    <!-- : Card actions -->
                    <div class="flex items-center gap-2 pt-3 border-t border-outline-variant">
                        <Button variant="ghost" onclick={() => (previewingTask = t)}>Preview</Button>
                        <Button variant="secondary" onclick={() => (editingTask = t)}>Edit</Button>
                        <button
                            type="button"
                            class="ml-auto text-on-surface-variant hover:text-tertiary cursor-pointer p-1.5 rounded disabled:opacity-40"
                            onclick={() => duplicate(t)}
                            aria-label="Duplicate task"
                            disabled={actioningId === t.id}
                        >
                            <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                            >
                                <rect x="9" y="9" width="13" height="13" rx="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                            </svg>
                        </button>
                        {#if t.status !== "Published"}
                            <button
                                type="button"
                                class="text-on-surface-variant hover:text-primary cursor-pointer p-1.5 rounded disabled:opacity-40"
                                onclick={() => changeStatus(t, "Published")}
                                aria-label="Publish task"
                                disabled={actioningId === t.id}
                            >
                                <svg
                                    width="16"
                                    height="16"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2"
                                >
                                    <polyline points="5 12 10 17 19 7" />
                                </svg>
                            </button>
                        {/if}
                        {#if t.status !== "Archived"}
                            <button
                                type="button"
                                class="text-on-surface-variant hover:text-error cursor-pointer p-1.5 rounded disabled:opacity-40"
                                onclick={() => changeStatus(t, "Archived")}
                                aria-label="Archive task"
                                disabled={actioningId === t.id}
                            >
                                <svg
                                    width="16"
                                    height="16"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2"
                                >
                                    <path
                                        d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"
                                    />
                                </svg>
                            </button>
                        {/if}
                    </div>
                </div>
            {/each}
        </div>
        <Pagination {page} limit={PAGE_SIZE} total={items.length} onPageChange={(p: number) => (page = p)} />
    {/if}
</div>

{#if showCreateForm}
    <TaskForm
        mode="create"
        processId={process.id}
        onClose={() => (showCreateForm = false)}
        onSaved={async () => {
            await fetchTasks();
        }}
    />
{/if}

{#if editingTask}
    <TaskForm
        mode="edit"
        task={editingTask}
        processId={process.id}
        onClose={() => (editingTask = null)}
        onSaved={async () => {
            await fetchTasks();
        }}
    />
{/if}

<TaskPreview
    task={previewingTask}
    processId={process.id}
    open={previewingTask !== null}
    onClose={() => (previewingTask = null)}
/>
