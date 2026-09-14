<script lang="ts">
    import type { AttemptSchema } from "@lms/shared/spec/common";
    import type {
        CourseSchema,
        enrollmentProgressResponseSchema,
        EnrollmentSchema,
        ItemSchema,
        ModuleSchema,
    } from "@lms/shared/spec/course.spec";
    import type { TaskSchema } from "@lms/shared/spec/task.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Player from "@/lib/player/Player.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { p, route } from "@/stores/router";

    type Attempt = z.infer<typeof AttemptSchema>;
    type Item = z.infer<typeof ItemSchema> & { progress: Attempt | null };
    type Module = z.infer<typeof ModuleSchema> & { items: Item[] };
    type Enrollment = z.infer<typeof EnrollmentSchema>;
    type Course = z.infer<typeof CourseSchema>;
    type ProgressResponse = z.infer<typeof enrollmentProgressResponseSchema>;
    type Task = z.infer<typeof TaskSchema>;
    type Answer = { questionId: string; selectedOptionIds: string[] };

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const enrollmentId = route.params.enrollmentId!;

    // Course + progress state
    let course = $state<Course | null>(null);
    let progressData = $state<ProgressResponse | null>(null);
    let activeItemId = $state<string | null>(null);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    // expandedIdMap pattern from QuestionTable; `?? false` collapses freshly-loaded modules.
    let expandedModuleMap = $state<Record<string, boolean>>({});
    let starting = $state(false);
    let submitting = $state(false);
    let actionError = $state<string | null>(null);
    let completionMessage = $state<string | null>(null);
    let taskRecord = $state<Task | null>(null);

    // Fetch progress + course in parallel, then auto-select the first item.
    async function fetchData() {
        loading = true;
        loadError = null;
        try {
            const [progressRes, enrollmentInfo] = await Promise.all([
                client.course.progress.$get({ param: { enrollment_id: enrollmentId } }),
                getEnrollmentCourse(),
            ]);

            if (progressRes.status === 200) {
                progressData = progressRes.data as ProgressResponse;
            }

            course = enrollmentInfo;

            // The first item is always unlockable; select it so the Player shows its start screen.
            if (progressData && progressData.modules.length > 0) {
                const firstModule = progressData.modules[0];
                expandedModuleMap[firstModule.id] = true;
                const firstItem = firstModule.items[0];
                if (firstItem) activeItemId = firstItem.id;
            }
        } catch {
            loadError = "Failed to load course.";
        } finally {
            loading = false;
        }
        void fetchTaskForActive();
    }

    // Lazily fetch progress if missing, then resolve the Course record.
    async function getEnrollmentCourse(): Promise<Course | null> {
        if (!progressData) {
            const progressRes = await client.course.progress.$get({ param: { enrollment_id: enrollmentId } });
            if (progressRes.status === 200) {
                progressData = progressRes.data as ProgressResponse;
            }
        }
        const courseId = progressData?.enrollment.courseId;
        if (!courseId) return null;
        const res = await client.course.$get({ param: { course_id: courseId } });
        return res.status === 200 ? (res.data as Course) : null;
    }

    // Items in module→item sort order; used to derive locked state and counts.
    const orderedItems = $derived(progressData?.modules.flatMap(m => m.items) ?? []);

    // Locked unless the previous ordered item is Completed; the first item is never locked so a fresh course shows its start screen.
    const lockedItemIds = $derived.by(() => {
        const ids = new Set<string>();
        for (let i = 0; i < orderedItems.length; i++) {
            const item = orderedItems[i];
            if (i === 0) continue;
            const prevCompleted = orderedItems[i - 1].progress?.status === "Completed";
            if (!item.progress && !prevCompleted) ids.add(item.id);
        }
        return ids;
    });

    const activeItem = $derived(orderedItems.find(i => i.id === activeItemId) ?? null);

    // The attempt id for the active item's latest attempt (null if not started).
    const activeAttemptId = $derived(activeItem?.progress?.id ?? null);

    // Fetch the Task record for the active item if it's a quiz (Player needs it for the header).
    async function fetchTaskForActive() {
        taskRecord = null;
        const item = activeItem;
        if (!item || item.metaAssignment.type !== "Task" || !item.metaAssignment.taskId) return;
        try {
            const res = await client.task.$get({ param: { task_id: item.metaAssignment.taskId } });
            if (res.status === 200) taskRecord = res.data as Task;
        } catch {
            // Non-critical — the Player surfaces its own load error.
        }
    }

    // Returns the new attempt row's id so the Player can fetch questions before the reload propagates.
    async function startItem(item: Item): Promise<string | null | undefined> {
        if (lockedItemIds.has(item.id) || starting) return null;
        starting = true;
        actionError = null;
        try {
            const res = await client.course.progress.start.$patch({
                param: { enrollment_id: enrollmentId, item_id: item.id },
            });
            if (res.status === 200) {
                void fetchData();
                return (res.data as Attempt).id;
            } else if (res.status === 422) {
                actionError = (res.data as { message: string })?.message ?? "Cannot start this item.";
            }
        } catch {
            actionError = "Unable to reach the server.";
        } finally {
            starting = false;
        }
        return null;
    }

    // Task items send answers from the Player; content items pass an empty array.
    async function submitItem(item: Item, answers: Answer[]): Promise<boolean> {
        if (submitting) return false;
        submitting = true;
        actionError = null;
        try {
            const res = await client.course.progress.submit.$patch({
                param: { enrollment_id: enrollmentId, item_id: item.id },
                json: item.metaAssignment.type === "Task" ? { answers } : {},
            });
            if (res.status === 200) {
                await fetchData();
                completionMessage =
                    item.metaAssignment.type === "Task" ? "Quiz submitted." : "Item completed successfully.";
                return true;
            } else if (res.status === 422) {
                actionError = (res.data as { message: string })?.message ?? "Cannot submit this item.";
            }
        } catch {
            actionError = "Unable to reach the server.";
        } finally {
            submitting = false;
        }
        return false;
    }

    // Overall progress stats
    const totalItems = $derived(orderedItems.length);
    const completedItems = $derived(orderedItems.filter(i => i.progress?.status === "Completed").length);
    const inProgressItems = $derived(orderedItems.filter(i => i.progress?.status === "In Progress").length);
    const notStartedItems = $derived(totalItems - completedItems - inProgressItems);
    const completionPct = $derived(totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0);

    const isCourseComplete = $derived(totalItems > 0 && completedItems === totalItems);

    function formatDuration(min?: number): string {
        if (!min) return "";
        if (min < 60) return `${min} min`;
        return `${Math.floor(min / 60)}h ${min % 60}m`;
    }

    // Initial course + progress load on mount
    void fetchData();
</script>

<div class="flex h-screen">
    <!-- Left: module/item sidebar (within the player, separate from persistent nav) -->
    <aside class="w-[300px] shrink-0 bg-surface-dim border-r border-outline-variant overflow-y-auto">
        <div class="px-5 py-5 border-b border-outline-variant">
            <h2 class="font-display text-base font-bold text-fg truncate">{course?.title ?? "Course"}</h2>
            <p class="text-xs text-on-surface-variant mt-1">
                {course?.modules.length ?? 0} modules · {totalItems} items
            </p>
        </div>

        <!-- Overall progress -->
        <div class="px-5 py-4 border-b border-outline-variant">
            <div class="flex items-center justify-between mb-2">
                <span class="text-xs font-semibold text-on-surface-variant">Progress</span>
                <span class="text-xs font-semibold text-fg">{completionPct}%</span>
            </div>
            <div class="flex h-1.5 rounded-full overflow-hidden bg-surface-container-high">
                <div class="h-full bg-primary" style="width: {completionPct}%"></div>
            </div>
            <p class="text-xs text-on-surface-variant mt-1.5">{completedItems} of {totalItems} items completed</p>
        </div>

        <!-- Modules -->
        <div class="py-2">
            {#each progressData?.modules ?? [] as mod}
                <div class="mb-1">
                    <button
                        class="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-surface-container cursor-pointer transition-colors"
                        onclick={() => (expandedModuleMap[mod.id] = !expandedModuleMap[mod.id])}
                    >
                        <div class="min-w-0">
                            <p class="text-sm font-semibold text-fg truncate">
                                {mod.sortOrder}. {mod.title}
                            </p>
                            <p class="text-xs text-on-surface-variant">
                                {mod.items.filter(i => i.progress?.status === "Completed").length}/{mod.items.length} done
                            </p>
                        </div>
                        <svg
                            class="w-4 h-4 text-on-surface-variant transition-transform {expandedModuleMap[mod.id]
                                ? 'rotate-90'
                                : ''}"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                        >
                            <path d="m9 18 6-6-6-6" />
                        </svg>
                    </button>

                    {#if expandedModuleMap[mod.id]}
                        <div class="pb-1">
                            {#each mod.items as item}
                                {@const locked = lockedItemIds.has(item.id)}
                                {@const status = item.progress?.status ?? "Pending"}
                                <button
                                    class="w-full flex items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-surface-container cursor-pointer transition-colors {activeItemId ===
                                    item.id
                                        ? 'bg-surface-container text-fg'
                                        : 'text-on-surface-variant'}"
                                    onclick={() => {
                                        if (!locked) {
                                            activeItemId = item.id;
                                            void fetchTaskForActive();
                                        }
                                    }}
                                    disabled={locked}
                                >
                                    {#if status === "Completed"}
                                        <svg
                                            class="w-4 h-4 text-primary shrink-0"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            stroke-width="2.5"
                                        >
                                            <path d="M20 6 9 17l-5-5" />
                                        </svg>
                                    {:else if status === "In Progress"}
                                        <div class="w-4 h-4 rounded-full border-2 border-tertiary shrink-0"></div>
                                    {:else if locked}
                                        <svg
                                            class="w-4 h-4 text-outline shrink-0"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            stroke-width="2"
                                        >
                                            <rect x="5" y="11" width="14" height="10" rx="2" />
                                            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                                        </svg>
                                    {:else}
                                        <div
                                            class="w-4 h-4 rounded-full border-2 border-outline-variant shrink-0"
                                        ></div>
                                    {/if}
                                    <span class="truncate">{item.metaAssignment.type}</span>
                                </button>
                            {/each}
                        </div>
                    {/if}
                </div>
            {/each}
        </div>
    </aside>

    <!-- Right: active item content -->
    <div class="flex-1 overflow-y-auto">
        <div class="px-8 py-10">
            {#if loading}
                <div class="animate-pulse">
                    <div class="h-6 bg-surface-container-high rounded w-1/3 mb-4"></div>
                    <div class="h-4 bg-surface-container-high rounded w-1/2 mb-8"></div>
                    <div class="h-32 bg-surface-container-high rounded mb-4"></div>
                </div>
            {:else if loadError}
                <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
                    {loadError}
                </div>
            {:else if isCourseComplete}
                <!-- Completion screen -->
                <div class="text-center py-20">
                    <div class="w-16 h-16 mx-auto bg-primary rounded-full grid place-items-center mb-6">
                        <svg
                            class="w-8 h-8 text-on-primary"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2.5"
                        >
                            <path d="M20 6 9 17l-5-5" />
                        </svg>
                    </div>
                    <h2 class="font-display text-2xl font-extrabold text-fg mb-3">Course Complete!</h2>
                    <p class="text-sm text-on-surface-variant mb-6">
                        You've completed all {totalItems} items across {course?.modules.length ?? 0} modules in "{course?.title}".
                    </p>
                    <a
                        href={p("/process/:processCode/courses", { params: { processCode: process.code } })}
                        class="text-sm text-primary hover:underline no-underline"
                    >
                        Back to Courses
                    </a>
                </div>
            {:else if !activeItem}
                <div class="text-center py-20">
                    <p class="text-sm text-on-surface-variant">Select an item from the curriculum to begin.</p>
                </div>
            {:else}
                <!-- : Route-level action feedback (the Player owns its own header and error display) -->
                {#if actionError}
                    <div
                        class="rounded-md px-5 py-3 text-sm leading-relaxed bg-error-container text-on-error-container mb-4"
                        role="alert"
                    >
                        {actionError}
                    </div>
                {/if}
                {#if completionMessage}
                    <div
                        class="rounded-md px-5 py-3 text-sm leading-relaxed bg-primary-container text-on-primary-container mb-4"
                        role="status"
                    >
                        {completionMessage}
                    </div>
                {/if}

                {#if lockedItemIds.has(activeItem.id)}
                    <div class="bg-surface-container rounded-md p-8 text-center">
                        <svg
                            class="w-10 h-10 mx-auto text-outline mb-4"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                        >
                            <rect x="5" y="11" width="14" height="10" rx="2" />
                            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                        </svg>
                        <p class="text-sm text-on-surface-variant">
                            This item is locked. Complete the previous item to unlock it.
                        </p>
                    </div>
                {:else}
                    <Player
                        attemptId={activeAttemptId}
                        item={activeItem}
                        task={taskRecord ?? undefined}
                        onStart={() => startItem(activeItem)}
                        onSubmit={answers => submitItem(activeItem, answers)}
                    />
                {/if}
            {/if}
        </div>
    </div>
</div>
