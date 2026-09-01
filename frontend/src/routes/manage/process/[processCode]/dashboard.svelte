<script lang="ts">
    import type { AssignmentSchema } from "@lms/shared/spec/assignment.spec";
    import type { EnrollmentSchema } from "@lms/shared/spec/course.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import StatusBreakdownCard from "@/lib/components/StatusBreakdownCard.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";

    type Assignment = z.infer<typeof AssignmentSchema>;
    type Enrollment = z.infer<typeof EnrollmentSchema>;

    type StatusBreakdown = { total: number; completed: number; inProgress: number; overdue: number; pending: number };

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    // Process-wide assignment + enrollment records used to compute the dashboard breakdowns
    let assignments = $state<Assignment[]>([]);
    let enrollments = $state<Enrollment[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);

    // Initial dashboard data load on mount
    $effect(() => {
        void fetchData();
    });

    // Load all process assignments and enrollments in parallel
    async function fetchData() {
        loading = true;
        loadError = null;
        try {
            const [assignRes, enrollRes] = await Promise.all([
                client.assignment.process.$get({ param: { process_id: process.id }, query: {} }),
                client.course.enrollments.process.$get({ param: { process_id: process.id } }),
            ]);
            if (assignRes.status === 200) assignments = assignRes.data as Assignment[];
            if (enrollRes.status === 200) enrollments = enrollRes.data as Enrollment[];
        } catch {
            loadError = "Failed to load dashboard data.";
        } finally {
            loading = false;
        }
    }

    // Tally items into completed / in-progress / overdue / pending buckets, promoting not-completed-and-past-due items to overdue
    function computeBreakdown(items: { status: string; dueDate: string }[]): StatusBreakdown {
        const now = Date.now();
        let completed = 0,
            inProgress = 0,
            overdue = 0,
            pending = 0;
        for (const item of items) {
            const isOverdue =
                (item.status === "Pending" || item.status === "In Progress") && new Date(item.dueDate).getTime() < now;
            if (isOverdue) overdue++;
            else if (item.status === "Completed") completed++;
            else if (item.status === "In Progress") inProgress++;
            else pending++;
        }
        return { total: items.length, completed, inProgress, overdue, pending };
    }

    // Status breakdowns for the two dashboard cards
    const assignmentBreakdown = $derived(
        computeBreakdown(assignments.map(a => ({ status: a.status, dueDate: a.metaAssignment.dueDate }))),
    );
    const enrollmentBreakdown = $derived(computeBreakdown(enrollments));
</script>

<div class="px-8 py-10">
    <PageHeader
        title="Process-wide status at a glance"
        subtitle="Track assignments, courses, and module performance across all trainees in {process.name}."
    />

    {#if loading}
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {#each Array(2) as _}
                <div class="bg-surface-container rounded-md p-6 animate-pulse">
                    <div class="h-5 bg-surface-container-high rounded w-1/3 mb-4"></div>
                    <div class="h-2 bg-surface-container-high rounded mb-4"></div>
                    <div class="h-4 bg-surface-container-high rounded w-1/2"></div>
                </div>
            {/each}
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else}
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-10">
            <StatusBreakdownCard
                title="Assignments"
                breakdown={assignmentBreakdown}
                emptyMessage="No assignments in this process yet."
            />
            <StatusBreakdownCard
                title="Courses"
                breakdown={enrollmentBreakdown}
                emptyMessage="No course enrollments in this process yet."
            />
        </div>

        <!-- Module bottlenecks -->
        <div class="bg-surface-container rounded-md p-6">
            <h3 class="font-display text-base font-semibold text-fg mb-2">Module Bottlenecks</h3>
            <p class="text-sm text-on-surface-variant">
                No attempt data yet. Module performance will appear here once trainees begin completing tasks.
            </p>
        </div>
    {/if}
</div>
