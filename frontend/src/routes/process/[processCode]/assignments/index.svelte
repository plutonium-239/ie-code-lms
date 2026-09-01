<script lang="ts">
    import type { AssignmentSchema } from "@lms/shared/spec/assignment.spec";
    import { SquareArrowRightEnter } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import FilterPills from "@/lib/components/FilterPills.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import Pagination from "@/lib/components/Pagination.svelte";
    import SearchInput from "@/lib/components/SearchInput.svelte";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { getAuth } from "@/stores/auth.svelte";
    import { navigate, p, searchParams } from "@/stores/router";

    type Assignment = z.infer<typeof AssignmentSchema>;
    type StoredStatus = "Pending" | "In Progress" | "Completed" | "Failed";

    const auth = getAuth();
    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    const PAGE_SIZE = 20;

    // Assignment data + UI state
    let items = $state<Assignment[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let searchValue = $state("");
    let activeFilter = $state("all");
    let refreshing = $state(false);
    let page = $state(1);

    // Debounced search — the fetch $effect watches debouncedSearch, but the debounce itself is event-driven (onSearch)
    let debouncedSearch = $state("");
    let searchTimer: ReturnType<typeof setTimeout> | undefined;

    const statusFilters = [
        { value: "all", label: "All" },
        { value: "Pending", label: "Pending" },
        { value: "In Progress", label: "In Progress" },
        { value: "Completed", label: "Completed" },
        { value: "Failed", label: "Failed" },
        { value: "Overdue", label: "Overdue" },
    ] as const;

    // Read initial filter from URL search params
    $effect(() => {
        const urlStatus = searchParams.get("status") as string;
        if (urlStatus && statusFilters.some(f => f.label === urlStatus)) {
            activeFilter = urlStatus;
        }
    });

    $effect(() => {
        void fetchAssignments();
    });

    // "Overdue" is a computed status (not stored) — fetch all statuses and filter client-side; other statuses use the server param + pagination
    const isOverdueMode = $derived(activeFilter === "Overdue");

    async function fetchAssignments() {
        loading = true;
        loadError = null;
        try {
            const res = await client.assignment.user.$get({
                param: { process_id: process.id, user_id: auth.user!.id },
                query: {
                    ...(debouncedSearch.trim() && { query: debouncedSearch.trim() }),
                    ...(activeFilter !== "all" && !isOverdueMode && { status: activeFilter as StoredStatus }),
                    ...(isOverdueMode ? { limit: 9999 } : { page, limit: PAGE_SIZE }),
                },
            });
            if (res.status === 200) {
                items = res.data as Assignment[];
            } else {
                loadError = "Failed to load assignments.";
            }
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    // In overdue mode, filter the full list client-side; otherwise the server already filtered
    const displayItems = $derived(isOverdueMode ? items.filter(a => isOverdue(a)) : items);

    async function handleRefresh() {
        refreshing = true;
        await fetchAssignments();
        refreshing = false;
    }

    function isOverdue(a: Assignment): boolean {
        return (
            (a.status === "Pending" || a.status === "In Progress") &&
            new Date(a.metaAssignment.dueDate).getTime() < Date.now()
        );
    }

    function daysOverdue(a: Assignment): number {
        return Math.floor((Date.now() - new Date(a.metaAssignment.dueDate).getTime()) / 86400000);
    }

    function getDisplayStatus(a: Assignment): string {
        if (isOverdue(a)) return "overdue";
        if (a.status === "Completed") return "completed";
        if (a.status === "In Progress") return "in-progress";
        return "pending";
    }

    function formatDate(iso: string): string {
        return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    // Start (Pending) and Reattempt (Completed/Failed) both call /start then navigate to take mode.
    let startingId = $state<string | null>(null);

    async function handleStart(a: Assignment) {
        if (startingId) return;
        startingId = a.id;
        try {
            const res = await client.assignment.start.$patch({ param: { assignment_id: a.id } });
            if (res.status === 200) {
                navigate("/process/:processCode/assignments/:assignmentId", {
                    params: { processCode: process.code, assignmentId: a.id },
                    search: { mode: "take" },
                });
            } else {
                toast.error({ title: "Could not start", description: res.data.message });
            }
        } catch {
            toast.error({ title: "Could not start", description: "Network error" });
        } finally {
            startingId = null;
        }
    }
</script>

<div class="px-8 py-10">
    <PageHeader
        title="My Assignments"
        subtitle="Everything assigned to you — content to review and tasks to complete."
    />

    <!-- Controls -->
    <div class="flex flex-wrap items-center gap-4 mb-8">
        <SearchInput
            value={searchValue}
            placeholder="Search assignments…"
            ariaLabel="Search assignments"
            oninput={v => {
                searchValue = v;
                page = 1;
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => (debouncedSearch = v), 300);
            }}
        />
        <FilterPills
            options={statusFilters}
            active={activeFilter}
            label="Status"
            ariaLabel="Filter assignments by status"
            onselect={v => {
                activeFilter = v;
                page = 1;
            }}
        />
        <Button variant="secondary" onclick={handleRefresh} disabled={refreshing}>
            {refreshing ? "Refreshing…" : "Refresh"}
        </Button>
    </div>

    {#if loading}
        <div class="space-y-4">
            {#each Array(3) as _}
                <div class="bg-surface-container rounded-md p-6 animate-pulse">
                    <div class="h-5 bg-surface-container-high rounded w-1/3 mb-3"></div>
                    <div class="h-4 bg-surface-container-high rounded w-1/2 mb-2"></div>
                    <div class="h-3 bg-surface-container-high rounded w-1/4"></div>
                </div>
            {/each}
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else if displayItems.length === 0}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">
                {#if searchValue}
                    No assignments match "{searchValue}".
                {:else}
                    No assignments {activeFilter !== "all" ? `with status "${activeFilter}"` : "assigned to you"} yet.
                {/if}
            </p>
        </div>
    {:else}
        <!-- Assignment list -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {#each displayItems as a (a.id)}
                <div class="bg-surface-container border border-outline-variant rounded-md p-5">
                    <div class="flex items-start justify-between mb-3">
                        <div class="flex items-center gap-2">
                            <span
                                class="text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full {a
                                    .metaAssignment.type === 'Content'
                                    ? 'bg-tertiary-container text-on-tertiary-container'
                                    : 'bg-secondary-container text-on-secondary-container'}"
                            >
                                {a.metaAssignment.type}
                            </span>
                            {#if a.metaAssignment.type === "Task" && a.metaAssignment.isPractice}
                                <span
                                    class="text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container"
                                >
                                    Practice
                                </span>
                            {:else if a.metaAssignment.type === "Task"}
                                <span
                                    class="text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-error-container text-on-error-container"
                                >
                                    Test
                                </span>
                            {/if}
                            <StatusBadge
                                status={getDisplayStatus(a) as any}
                                label={isOverdue(a) ? `Overdue · ${daysOverdue(a)} days` : undefined}
                            />
                        </div>
                    </div>

                    <h3 class="font-display text-base font-semibold text-fg mb-2">
                        {a.metaAssignment.title ?? "Untitled assignment"}
                    </h3>

                    <div class="flex items-center gap-4 text-xs text-on-surface-variant mb-4">
                        <span>Assigned {formatDate(a.createdAt)}</span>
                        <span class={isOverdue(a) ? "text-error font-semibold" : ""}>
                            Due {formatDate(a.metaAssignment.dueDate)}
                        </span>
                    </div>

                    <!-- : Card actions — review + reattempt for attempted, start/resume otherwise -->
                    <div class="flex items-center gap-3">
                        {#if a.status === "Completed" || a.status === "Failed"}
                            <Button
                                variant="secondary"
                                href={p("/process/:processCode/assignments/:assignmentId", {
                                    params: { processCode: process.code, assignmentId: a.id },
                                    search: { mode: "review" },
                                })}
                            >
                                Review
                            </Button>
                            <Button onclick={() => handleStart(a)} disabled={startingId === a.id}>
                                {startingId === a.id ? "Starting…" : a.status === "Failed" ? "Retake" : "Reattempt"}
                            </Button>
                        {:else if a.status === "In Progress"}
                            <Button
                                href={p("/process/:processCode/assignments/:assignmentId", {
                                    params: { processCode: process.code, assignmentId: a.id },
                                    search: { mode: "take" },
                                })}
                            >
                                <SquareArrowRightEnter size={20} />
                                Resume unsubmitted attempt
                            </Button>
                        {:else}
                            <Button onclick={() => handleStart(a)} disabled={startingId === a.id}>
                                {startingId === a.id ? "Starting…" : "Start"}
                            </Button>
                        {/if}
                    </div>
                </div>
            {/each}
        </div>
        {#if !isOverdueMode}
            <Pagination {page} limit={PAGE_SIZE} total={items.length} onPageChange={(p: number) => (page = p)} />
        {/if}
    {/if}
</div>
