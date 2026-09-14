<script lang="ts">
    import type { assignmentTypeValues } from "@lms/shared/enums";
    import type { AssignmentSchema } from "@lms/shared/spec/assignment.spec";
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
    import { TASK_CONTENT_BADGE, type BadgeStatus } from "@/utils";

    type Assignment = z.infer<typeof AssignmentSchema>;
    type User = z.infer<typeof UserScopedToProcessSchema>;

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const metaAssignmentId = $derived(route.params.metaAssignmentId ?? "");

    let assignments = $state<Assignment[]>([]);
    let users = $state<User[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let submitting = $state(false);

    // Selected trainee ids for the add form
    let selectedIds = $state<string[]>([]);
    let userSearch = $state("");

    $effect(() => {
        if (!metaAssignmentId) return;
        void fetchData();
    });

    async function fetchData() {
        loading = true;
        loadError = null;
        try {
            const [assignRes, usersRes] = await Promise.all([
                client.assignment.process.$get({
                    param: { process_id: process.id },
                    query: { meta_assignment_id: metaAssignmentId },
                }),
                client.user.process.$get({ param: { process_id: process.id }, query: { limit: 9999 } }),
            ]);
            if (assignRes.status === 200) assignments = assignRes.data as Assignment[];
            if (usersRes.status === 200) users = (usersRes.data as User[]).filter(u => u.role === "Trainee");
        } catch {
            loadError = "Failed to load data.";
        } finally {
            loading = false;
        }
    }

    // Trainees already assigned to this meta-assignment
    const assignedTraineeIds = $derived(new Set(assignments.map(a => a.traineeId)));

    // Trainees not yet assigned
    const availableUsers = $derived(users.filter(u => !assignedTraineeIds.has(u.id)));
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

    // Header info derived from the first assignment (all share the same meta)
    const metaAssignment = $derived(assignments[0]?.metaAssignment ?? null);

    function formatDate(iso: string): string {
        return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    async function handleAssign() {
        if (selectedIds.length === 0 || submitting) return;
        submitting = true;
        try {
            const res = await client.assignment.assign.$post({ json: { metaAssignmentId, traineeIds: selectedIds } });
            if (res.status === 201) {
                toast.success({
                    description: `Assigned to ${selectedIds.length} trainee${selectedIds.length === 1 ? "" : "s"}.`,
                });
                selectedIds = [];
                await fetchData();
            } else {
                toast.error({
                    description: (res.data as { message?: string })?.message ?? "Failed to assign trainees.",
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
    <title>{metaAssignment?.title ?? "Assignment"} — Manage Trainees — {process.name}</title>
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
    {:else if metaAssignment}
        <!-- : Header — title, metadata, back -->
        <div class="flex flex-wrap gap-2">
            <div class="grow bg-surface-container rounded-md p-4 flex flex-col">
                <h1 class="font-display text-4xl font-extrabold tracking-[-0.03em] leading-[1.05] text-primary mb-4">
                    {metaAssignment.title ?? "Untitled"}
                </h1>
                <h2 class="font-display text-base text-fg text-right mt-auto">
                    Due <span class="rounded-xs font-bold px-1 bg-tertiary text-on-tertiary"
                        >{formatDate(metaAssignment.dueDate)}</span
                    >
                </h2>
            </div>
            <div
                class="grow bg-surface-container rounded-md p-4 items-center px-4 grid grid-cols-[0fr_1fr] whitespace-nowrap gap-x-8 gap-y-3"
            >
                <span class="text-on-surface-variant">Type: </span>
                <StatusBadge status={TASK_CONTENT_BADGE[metaAssignment.type]} label={metaAssignment.type} />
                <span class="text-on-surface-variant">Trainees: </span>
                <span class="text-on-surface">{assignments.length}</span>
                {#if metaAssignment.type === "Task"}
                    <span class="text-on-surface-variant">Passing: </span>
                    <span class="text-on-surface">{metaAssignment.passingPercentage}%</span>
                    <span class="text-on-surface-variant">Practice: </span>
                    <span class="text-on-surface">{metaAssignment.isPractice ? "Yes" : "No"}</span>
                {/if}
            </div>
            <div class="bg-surface-container rounded-md p-4 flex items-center">
                <Button variant="secondary" href={backHref} class="h-full text-lg">
                    <ScanSearch size={24} /> Go To Analytics
                </Button>
            </div>
        </div>

        <!-- : Two-column layout: current assignees + add trainees -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-2">
            <!-- : Current assignees -->
            <div class="bg-surface-container rounded-md p-6">
                <h3 class="font-display text-base font-semibold text-fg mb-4">
                    Current Trainees ({assignments.length})
                </h3>
                {#if assignments.length === 0}
                    <p class="text-sm text-on-surface-variant">No trainees assigned yet.</p>
                {:else}
                    <div class="space-y-2">
                        {#each assignments as a (a.id)}
                            {@const user = users.find(u => u.id === a.traineeId)}
                            <div
                                class="flex items-center justify-between gap-3 border-b border-outline-variant pb-2 last:border-b-0"
                            >
                                <div class="min-w-0">
                                    <p class="text-sm font-semibold text-fg truncate">{user?.name ?? "Unknown"}</p>
                                    <p class="text-xs text-on-surface-variant">{user?.empId ?? "—"}</p>
                                </div>
                                <StatusBadge
                                    status={a.status === "Completed"
                                        ? "completed"
                                        : a.status === "In Progress"
                                          ? "in-progress"
                                          : a.status === "Failed"
                                            ? "overdue"
                                            : "pending"}
                                    label={a.status}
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
                    <p class="text-sm text-on-surface-variant">All trainees in this process are already assigned.</p>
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
                                ? "Assigning…"
                                : `Assign ${selectedIds.length} trainee${selectedIds.length === 1 ? "" : "s"}`}
                        </Button>
                    {/if}
                {/if}
            </div>
        </div>
    {:else}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">Assignment not found.</p>
        </div>
    {/if}
</div>
