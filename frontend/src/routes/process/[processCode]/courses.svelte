<script lang="ts">
    import type { CourseSchema, EnrollmentSchema } from "@lms/shared/spec/course.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import FilterPills from "@/lib/components/FilterPills.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import ProgressBar from "@/lib/components/ProgressBar.svelte";
    import SearchInput from "@/lib/components/SearchInput.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { getAuth } from "@/stores/auth.svelte";
    import { navigate, p, searchParams } from "@/stores/router";

    type Enrollment = z.infer<typeof EnrollmentSchema>;
    type Course = z.infer<typeof CourseSchema>;

    type CourseWithEnrollment = Enrollment & { course?: Course };

    const auth = getAuth();
    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    // Course data + UI state
    let enrollments = $state<CourseWithEnrollment[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let searchValue = $state("");
    let activeFilter = $state("all");

    const statusFilters = [
        { value: "all", label: "All" },
        { value: "Pending", label: "Pending" },
        { value: "In Progress", label: "In Progress" },
        { value: "Completed", label: "Completed" },
        { value: "Overdue", label: "Overdue" },
    ];

    // Sync the active status filter from the URL ?status= search param (supports deep-linking)
    $effect(() => {
        const urlStatus = searchParams.get("status") as string;
        if (urlStatus && statusFilters.some(f => f.label === urlStatus)) {
            activeFilter = urlStatus;
        }
    });

    // Initial course load on mount
    $effect(() => {
        void fetchCourses();
    });

    // Load the user's enrollments for this process, then fan out to fetch each enrollment's course details
    async function fetchCourses() {
        loading = true;
        loadError = null;
        try {
            const res = await client.course.enrollments.user.$get({
                param: { process_id: process.id, user_id: auth.user!.id },
            });
            if (res.status === 200) {
                const enrollmentsData = res.data as Enrollment[];
                // Fetch course details for each enrollment
                const coursesWithDetails = await Promise.all(
                    enrollmentsData.map(async e => {
                        const courseRes = await client.course.$get({ param: { course_id: e.courseId } });
                        return { ...e, course: courseRes.status === 200 ? (courseRes.data as Course) : undefined };
                    }),
                );
                enrollments = coursesWithDetails;
            } else {
                loadError = "Failed to load courses.";
            }
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    // Whether an enrollment is overdue: not completed and past its dueDate
    function isOverdue(e: Enrollment): boolean {
        return (e.status === "Pending" || e.status === "In Progress") && new Date(e.dueDate).getTime() < Date.now();
    }

    // Enrollments after the active status filter and search text are applied
    const filtered = $derived(
        enrollments.filter(e => {
            if (activeFilter === "Overdue") return isOverdue(e);
            if (activeFilter !== "all" && e.status !== activeFilter) return false;
            if (searchValue.trim()) {
                const q = searchValue.toLowerCase();
                return e.course?.title?.toLowerCase().includes(q);
            }
            return true;
        }),
    );

    // Summary counts driving the progress bar segments at the top of the page
    const total = $derived(enrollments.length);
    const completedCount = $derived(enrollments.filter(e => e.status === "Completed").length);
    const inProgressCount = $derived(enrollments.filter(e => e.status === "In Progress").length);
    const overdueCount = $derived(enrollments.filter(isOverdue).length);
    const completionPct = $derived(total > 0 ? Math.round((completedCount / total) * 100) : 0);

    const summarySegments = $derived(
        [
            { label: "Completed", value: completedCount, color: "bg-primary" },
            { label: "In Progress", value: inProgressCount, color: "bg-tertiary" },
            { label: "Overdue", value: overdueCount, color: "bg-error" },
            {
                label: "Pending",
                value: total - completedCount - inProgressCount - overdueCount,
                color: "bg-surface-container-highest",
            },
        ].filter(s => s.value > 0),
    );

    function formatDate(iso: string): string {
        return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    function moduleCount(course?: Course): number {
        return course?.modules?.length ?? 0;
    }

    function getActionLabel(status: string): string {
        if (status === "Completed") return "Review";
        if (status === "In Progress") return "Continue";
        return "Start";
    }

    function itemCount(course?: Course): number {
        return course?.modules?.reduce((sum, m) => sum + m.items.length, 0) ?? 0;
    }
</script>

<div class="px-8 py-10">
    <PageHeader title="Courses" subtitle="Your assigned courses and learning progress." />

    <!-- Controls -->
    <div class="flex flex-wrap items-center gap-4 mb-8">
        <SearchInput
            value={searchValue}
            placeholder="Search courses…"
            ariaLabel="Search courses"
            oninput={v => (searchValue = v)}
        />
        <FilterPills
            options={statusFilters}
            active={activeFilter}
            label="Status"
            ariaLabel="Filter courses by status"
            onselect={v => (activeFilter = v)}
        />
    </div>

    {#if loading}
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {#each Array(3) as _}
                <div class="bg-surface-container rounded-md p-6 animate-pulse">
                    <div class="h-32 bg-surface-container-high rounded-md mb-4"></div>
                    <div class="h-5 bg-surface-container-high rounded w-3/4 mb-2"></div>
                    <div class="h-3 bg-surface-container-high rounded w-1/2 mb-4"></div>
                    <div class="h-2 bg-surface-container-high rounded w-full mb-2"></div>
                </div>
            {/each}
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else}
        <!-- Progress summary -->
        {#if total > 0}
            <div class="bg-surface-container rounded-md p-6 mb-8">
                <div class="flex items-center justify-between mb-4">
                    <h3 class="font-display text-base font-semibold text-fg">Overall Progress</h3>
                    <span class="text-sm font-semibold text-fg">{completionPct}% complete</span>
                </div>
                <div class="flex h-2 rounded-full overflow-hidden bg-surface-container-high mb-4">
                    {#each summarySegments as seg}
                        <div class="h-full {seg.color}" style="width: {(seg.value / total) * 100}%"></div>
                    {/each}
                </div>
                <div class="flex flex-wrap gap-4 mb-2">
                    {#each summarySegments as seg}
                        <div class="flex items-center gap-2">
                            <span class="w-2.5 h-2.5 rounded-full {seg.color}"></span>
                            <span class="text-xs text-on-surface-variant">{seg.value} {seg.label}</span>
                        </div>
                    {/each}
                </div>
                <p class="text-xs text-on-surface-variant">{completedCount} of {total} courses completed</p>
            </div>

            <!-- Summary tiles -->
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                <div class="bg-surface-container rounded-md p-5">
                    <p class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">Total</p>
                    <p class="font-display text-2xl font-bold text-fg">{total}</p>
                </div>
                <div class="bg-surface-container rounded-md p-5">
                    <p class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">Completed</p>
                    <p class="font-display text-2xl font-bold text-fg">{completedCount}</p>
                </div>
                <div class="bg-surface-container rounded-md p-5">
                    <p class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">In Progress</p>
                    <p class="font-display text-2xl font-bold text-fg">{inProgressCount}</p>
                </div>
                <div class="bg-surface-container rounded-md p-5">
                    <p class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">Overdue</p>
                    <p class="font-display text-2xl font-bold text-fg">{overdueCount}</p>
                </div>
            </div>
        {/if}

        <!-- Course list -->
        {#if filtered.length === 0}
            <div class="bg-surface-container rounded-md p-10 text-center">
                <p class="text-sm text-on-surface-variant">
                    {#if searchValue}
                        No courses match "{searchValue}".
                    {:else}
                        No courses {activeFilter !== "all" ? `with status "${activeFilter}"` : "assigned to you"} yet.
                    {/if}
                </p>
            </div>
        {:else}
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {#each filtered as e}
                    <a
                        href={p("/process/:processCode/course/:enrollmentId", {
                            params: { processCode: process.code, enrollmentId: e.id },
                        })}
                        class="block text-left bg-surface-container border border-outline-variant rounded-md overflow-hidden hover:border-primary transition-colors no-underline"
                    >
                        {#if e.course?.thumbnail}
                            <div class="h-32 bg-surface-container-high overflow-hidden">
                                <img src={e.course.thumbnail} alt="" class="w-full h-full object-cover" />
                            </div>
                        {:else}
                            <div class="h-32 bg-surface-container-high grid place-items-center">
                                <span class="font-display text-2xl font-bold text-on-surface-variant">
                                    {e.course?.title?.slice(0, 2).toUpperCase() ?? "??"}
                                </span>
                            </div>
                        {/if}

                        <div class="p-5">
                            <h3 class="font-display text-base font-semibold text-fg mb-1">
                                {e.course?.title ?? "Untitled course"}
                            </h3>
                            <p class="text-sm text-on-surface-variant line-clamp-2 mb-3">
                                {e.course?.description ?? "No description provided."}
                            </p>

                            <div class="flex items-center gap-3 text-xs text-on-surface-variant mb-3">
                                <span>{moduleCount(e.course)} modules</span>
                                <span>·</span>
                                <span>{itemCount(e.course)} items</span>
                                {#if e.course?.estimatedDuration}
                                    <span>·</span>
                                    <span>{e.course.estimatedDuration} min</span>
                                {/if}
                            </div>

                            <div class="flex items-center gap-2 text-xs mb-4">
                                <span
                                    class="font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full {isOverdue(e)
                                        ? 'bg-error-container text-on-error-container'
                                        : e.status === 'Completed'
                                          ? 'bg-primary-container text-on-primary-container'
                                          : 'bg-tertiary-container text-on-tertiary-container'}"
                                >
                                    {isOverdue(e) ? "Overdue" : e.status}
                                </span>
                                <span class="text-on-surface-variant">Due {formatDate(e.dueDate)}</span>
                            </div>

                            <span class="text-sm font-semibold text-primary">
                                {getActionLabel(e.status)}
                            </span>
                        </div>
                    </a>
                {/each}
            </div>
        {/if}
    {/if}
</div>
