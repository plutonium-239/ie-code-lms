<script lang="ts">
    import { assignmentTypeValues } from "@lms/shared/enums";
    import type { AssignmentSchema } from "@lms/shared/spec/assignment.spec";
    import { Users } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import AssignmentForm from "@/lib/assignment/AssignmentForm.svelte";
    import Button from "@/lib/components/Button.svelte";
    import FilterPills from "@/lib/components/FilterPills.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import SearchInput from "@/lib/components/SearchInput.svelte";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { p } from "@/stores/router";

    type Assignment = z.infer<typeof AssignmentSchema>;
    type AssignmentType = (typeof assignmentTypeValues)[number];

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    let items = $state<Assignment[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let refreshing = $state(false);

    let searchValue = $state("");
    let activeType = $state("all");
    let activeStatus = $state("all");

    let showCreateForm = $state(false);

    const typeFilters = [{ value: "all", label: "All" }, ...assignmentTypeValues.map(v => ({ value: v, label: v }))];
    const statusFilters = [
        { value: "all", label: "All" },
        ...["Pending", "In Progress", "Completed"].map(v => ({ value: v, label: v })),
    ];

    // Group assignments by their reference id (taskId for Task, contentId for Content), preserving first-seen metadata + collecting assignee ids.
    const grouped = $derived.by(() => {
        const map = new Map<
            string,
            {
                key: string;
                title: string;
                type: AssignmentType;
                dueDate: string;
                statuses: string[];
                assigneeIds: string[];
                representativeId: string;
            }
        >();
        for (const a of items) {
            if (a.status === "Archived") continue;
            const key = a.metaAssignment.id;
            const existing = map.get(key);
            if (existing) {
                existing.statuses.push(a.status);
                existing.assigneeIds.push(a.traineeId);
            } else {
                map.set(key, {
                    key,
                    title:
                        a.metaAssignment.title ??
                        (a.metaAssignment.type === "Content" ? "Untitled content" : "Untitled task"),
                    type: a.metaAssignment.type,
                    dueDate: a.metaAssignment.dueDate,
                    statuses: [a.status],
                    assigneeIds: [a.traineeId],
                    representativeId: a.id,
                });
            }
        }
        return [...map.values()];
    });

    const filtered = $derived.by(() => {
        let result = grouped;
        if (activeType !== "all") result = result.filter(g => g.type === (activeType as AssignmentType));
        if (activeStatus !== "all") result = result.filter(g => g.statuses.some(s => s === activeStatus));
        if (searchValue.trim()) {
            const q = searchValue.toLowerCase();
            result = result.filter(g => g.title.toLowerCase().includes(q));
        }
        return result;
    });

    // Map a group's status set to the worst-case display status for the card badge
    function groupDisplayStatus(
        statuses: string[],
        dueDate: string,
    ): "completed" | "in-progress" | "overdue" | "pending" {
        if (statuses.every(s => s === "Completed")) return "completed";
        if (statuses.some(s => s === "In Progress")) return "in-progress";
        if (new Date(dueDate).getTime() < Date.now()) return "overdue";
        return "pending";
    }

    function formatDate(iso: string): string {
        return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    async function fetchAssignments() {
        loading = true;
        loadError = null;
        try {
            const res = await client.assignment.process.$get({ param: { process_id: process.id }, query: {} });
            if (res.status === 200) items = res.data as Assignment[];
            else loadError = "Failed to load assignments.";
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    async function handleRefresh() {
        refreshing = true;
        await fetchAssignments();
        refreshing = false;
    }

    $effect(() => {
        void fetchAssignments();
    });
</script>

<svelte:head>
    <title>Assign Work — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <PageHeader
        title="Assign Work"
        subtitle="Distribute content and tasks to trainees across {process.name}. Track who's started, who's behind, and who's done."
    />

    <div class="flex flex-wrap items-center gap-4 mb-6">
        <SearchInput
            value={searchValue}
            placeholder="Search assignments…"
            ariaLabel="Search assignments"
            oninput={v => (searchValue = v)}
        />
        <FilterPills
            options={typeFilters}
            active={activeType}
            label="Type"
            ariaLabel="Filter by type"
            onselect={v => (activeType = v)}
        />
        <FilterPills
            options={statusFilters}
            active={activeStatus}
            label="Status"
            ariaLabel="Filter by status"
            onselect={v => (activeStatus = v)}
        />
    </div>

    <div class="flex items-center justify-between mb-6">
        <p class="text-xs text-on-surface-variant">
            Showing {filtered.length} of {grouped.length} assignment{grouped.length === 1 ? "" : "s"}
        </p>
        <div class="flex items-center gap-2">
            <Button variant="secondary" onclick={handleRefresh} disabled={refreshing}>
                {refreshing ? "Refreshing…" : "Refresh"}
            </Button>
            <Button onclick={() => (showCreateForm = true)}>Assign Work</Button>
        </div>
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
    {:else if filtered.length === 0}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">
                {grouped.length === 0
                    ? "No assignments yet. Assign content or a task to get started."
                    : "No assignments match your filters."}
            </p>
        </div>
    {:else}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {#each filtered as g (g.key)}
                <div class="bg-surface-container border border-outline-variant rounded-md p-5 flex flex-col">
                    <!-- : Card header: type + status -->
                    <div class="flex items-start justify-between gap-3 mb-3">
                        <div class="min-w-0">
                            <h3 class="font-display text-sm font-semibold text-fg truncate">{g.title}</h3>
                            <p class="text-xs text-on-surface-variant">{g.type}</p>
                        </div>
                        <StatusBadge status={groupDisplayStatus(g.statuses, g.dueDate)} />
                    </div>

                    <!-- : Card metrics -->
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant mb-4">
                        <span>{g.assigneeIds.length} trainee{g.assigneeIds.length === 1 ? "" : "s"}</span>
                        <span>· due {formatDate(g.dueDate)}</span>
                        {#if g.statuses.filter(s => s === "Completed").length > 0}
                            <span>· {g.statuses.filter(s => s === "Completed").length} completed</span>
                        {/if}
                    </div>

                    <!-- : Card actions -->
                    <div class="flex items-center gap-2 pt-3 border-t border-outline-variant">
                        <Button
                            variant="secondary"
                            href={p("/manage/process/:processCode/assign/:metaAssignmentId", {
                                params: { processCode: process.code, metaAssignmentId: g.key },
                            })}
                        >
                            <Users size={16} /> Manage trainees
                        </Button>
                    </div>
                </div>
            {/each}
        </div>
    {/if}
</div>

{#if showCreateForm}
    <AssignmentForm
        processId={process.id}
        onClose={() => (showCreateForm = false)}
        onSaved={async () => {
            await fetchAssignments();
        }}
    />
{/if}
