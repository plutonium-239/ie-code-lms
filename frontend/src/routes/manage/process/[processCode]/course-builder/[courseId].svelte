<script lang="ts">
    import type { CourseSchema, EnrollmentSchema } from "@lms/shared/spec/course.spec";
    import type { UserScopedToProcessSchema } from "@lms/shared/spec/user.spec";
    import { ArrowLeft, ScanSearch, UserPlus } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { route, p } from "@/stores/router";
    import { statusValue } from "@/utils";

    type Course = z.infer<typeof CourseSchema>;
    type Enrollment = z.infer<typeof EnrollmentSchema>;
    type User = z.infer<typeof UserScopedToProcessSchema>;

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const courseId = $derived(route.params.courseId ?? "");

    let course = $state<Course | null>(null);
    let enrollments = $state<Enrollment[]>([]);
    let users = $state<User[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let submitting = $state(false);

    let selectedIds = $state<string[]>([]);
    let userSearch = $state("");

    $effect(() => {
        if (!courseId) return;
        void fetchData();
    });

    async function fetchData() {
        loading = true;
        loadError = null;
        try {
            const [courseRes, assigneesRes, usersRes] = await Promise.all([
                client.course.$get({ param: { course_id: courseId } }),
                client.course.assignees.$get({ param: { course_id: courseId } }),
                client.user.process.$get({ param: { process_id: process.id }, query: { limit: 9999 } }),
            ]);
            if (courseRes.status === 200) course = courseRes.data as Course;
            if (assigneesRes.status === 200) enrollments = assigneesRes.data as Enrollment[];
            if (usersRes.status === 200) users = (usersRes.data as User[]).filter(u => u.role === "Trainee");
        } catch {
            loadError = "Failed to load data.";
        } finally {
            loading = false;
        }
    }

    const enrolledTraineeIds = $derived(new Set(enrollments.map(e => e.traineeId)));
    const availableUsers = $derived(users.filter(u => !enrolledTraineeIds.has(u.id)));
    const filteredUsers = $derived.by(() => {
        const q = userSearch.trim().toLowerCase();
        if (!q) return availableUsers;
        return availableUsers.filter(
            u =>
                u.name.toLowerCase().includes(q) ||
                (u.email ?? "").toLowerCase().includes(q) ||
                u.empId.toLowerCase().includes(q),
        );
    });

    const lessonCount = $derived(course?.modules.reduce((sum, m) => sum + m.items.length, 0) ?? 0);

    function formatDate(iso: string): string {
        return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    async function handleAssign() {
        if (selectedIds.length === 0 || submitting) return;
        submitting = true;
        try {
            const res = await client.course.assign.$post({
                param: { course_id: courseId },
                json: { assigneeIds: selectedIds },
            });
            if (res.status === 201) {
                toast.success({
                    description: `Enrolled ${selectedIds.length} trainee${selectedIds.length === 1 ? "" : "s"}.`,
                });
                selectedIds = [];
                await fetchData();
            } else {
                toast.error({
                    description: (res.data as { message?: string })?.message ?? "Failed to enroll trainees.",
                });
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            submitting = false;
        }
    }

    const backHref = $derived(p("/manage/process/:processCode/analytics", { params: { processCode: process.code } }));
</script>

<svelte:head>
    <title>{course?.title ?? "Course"} — Manage Trainees — {process.name}</title>
</svelte:head>

<div class="px-8 py-10 flex flex-col flex-nowrap h-full w-full gap-4">
    {#if loading}
        <div class="bg-surface-container rounded-md p-8 animate-pulse">
            <div class="h-8 bg-surface-container-high rounded w-1/2 mb-4"></div>
            <div class="h-4 bg-surface-container-high rounded w-1/3 mb-8"></div>
            <div class="h-4 bg-surface-container-high rounded w-full mb-2"></div>
            <div class="h-4 bg-surface-container-high rounded w-3/4"></div>
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else if course}
        <!-- : Header — title, metadata, back -->
        <div class="flex flex-wrap gap-2">
            <div class="grow bg-surface-container rounded-md p-4">
                <h1 class="font-display text-4xl font-extrabold tracking-[-0.03em] leading-[1.05] text-primary mb-4">
                    {course.title}
                </h1>
                <h2 class="font-display text-base text-fg mb-3">{course.description ?? "No description provided."}</h2>
            </div>
            <div
                class="grow bg-surface-container rounded-md p-4 items-center px-4 grid grid-cols-[0fr_1fr] whitespace-nowrap gap-x-8 gap-y-3"
            >
                <span class="text-on-surface-variant">Status: </span>
                <StatusBadge status={statusValue(course.status)} label={course.status} />
                <span class="text-on-surface-variant">Modules: </span>
                <span class="text-on-surface">{course.modules.length}</span>
                <span class="text-on-surface-variant">Lessons: </span>
                <span class="text-on-surface">{lessonCount}</span>
                <span class="text-on-surface-variant">Enrolled: </span>
                <span class="text-on-surface">{enrollments.length}</span>
            </div>
            <div class="bg-surface-container rounded-md p-4 flex items-center">
                <Button variant="secondary" href={backHref} class="h-full text-lg">
                    <ScanSearch size={24} /> Go To Analytics
                </Button>
            </div>
        </div>

        <!-- : Two-column layout: current enrollments + add trainees -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <!-- : Current enrollments -->
            <div class="bg-surface-container rounded-md p-6">
                <h3 class="font-display text-base font-semibold text-fg mb-4">
                    Enrolled Trainees ({enrollments.length})
                </h3>
                {#if enrollments.length === 0}
                    <p class="text-sm text-on-surface-variant">No trainees enrolled yet.</p>
                {:else}
                    <div class="space-y-2">
                        {#each enrollments as e (e.id)}
                            {@const user = users.find(u => u.id === e.traineeId)}
                            <div
                                class="flex items-center justify-between gap-3 border-b border-outline-variant pb-2 last:border-b-0"
                            >
                                <div class="min-w-0">
                                    <p class="text-sm font-semibold text-fg truncate">{user?.name ?? "Unknown"}</p>
                                    <p class="text-xs text-on-surface-variant">
                                        {user?.empId ?? "—"} · Due {formatDate(e.dueDate)}
                                    </p>
                                </div>
                                <StatusBadge
                                    status={e.status === "Completed"
                                        ? "completed"
                                        : e.status === "In Progress"
                                          ? "in-progress"
                                          : e.status === "Failed"
                                            ? "overdue"
                                            : "pending"}
                                    label={e.status}
                                />
                            </div>
                        {/each}
                    </div>
                {/if}
            </div>

            <!-- : Add trainees -->
            <div class="bg-surface-container rounded-md p-6">
                <h3 class="font-display text-base font-semibold text-fg mb-4">Add Trainees</h3>
                {#if availableUsers.length === 0}
                    <p class="text-sm text-on-surface-variant">All trainees in this process are already enrolled.</p>
                {:else}
                    <TextInput
                        id="trainee-search"
                        placeholder="Search by name, email, or emp ID…"
                        bind:value={userSearch}
                    />
                    <div
                        class="mt-3 max-h-64 overflow-y-auto border border-outline-variant rounded-md divide-y divide-outline-variant"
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
                    {#if selectedIds.length > 0}
                        <Button onclick={handleAssign} disabled={submitting} class="mt-3">
                            <UserPlus size={18} />
                            {submitting
                                ? "Enrolling…"
                                : `Enroll ${selectedIds.length} trainee${selectedIds.length === 1 ? "" : "s"}`}
                        </Button>
                    {/if}
                {/if}
            </div>
        </div>
    {:else}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">Course not found.</p>
        </div>
    {/if}
</div>
