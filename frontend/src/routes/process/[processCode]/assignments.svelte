<script lang="ts">
	import PageHeader from "@/lib/components/PageHeader.svelte";
	import SearchInput from "@/lib/components/SearchInput.svelte";
	import FilterPills from "@/lib/components/FilterPills.svelte";
	import StatusBadge from "@/lib/components/StatusBadge.svelte";
	import Button from "@/lib/components/Button.svelte";
	import Pagination from "@/lib/components/Pagination.svelte";
	import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
	import { client } from "@/api/api-client";
	import { getAuth } from "@/stores/auth.svelte";
	import { searchParams } from "@/stores/router";
	import type { AssignmentSchema } from "@lms/shared/spec/assignment.spec";
	import type { z } from "zod";

	type Assignment = z.infer<typeof AssignmentSchema>;
	type StoredStatus = "Pending" | "In Progress" | "Completed";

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
					...(isOverdueMode
						? { limit: 9999 }
						: { page, limit: PAGE_SIZE }),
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
	const displayItems = $derived(
		isOverdueMode
			? items.filter(a => isOverdue(a))
			: items,
	);

	async function handleRefresh() {
		refreshing = true;
		await fetchAssignments();
		refreshing = false;
	}

	function isOverdue(a: Assignment): boolean {
		return (
			(a.status === "Pending" || a.status === "In Progress") &&
			new Date(a.dueDate).getTime() < Date.now()
		);
	}

	function daysOverdue(a: Assignment): number {
		return Math.floor((Date.now() - new Date(a.dueDate).getTime()) / 86400000);
	}

	function getDisplayStatus(a: Assignment): string {
		if (isOverdue(a)) return "overdue";
		if (a.status === "Completed") return "completed";
		if (a.status === "In Progress") return "in-progress";
		return "pending";
	}

	function formatDate(iso: string): string {
		return new Date(iso).toLocaleDateString(undefined, {
			month: "short",
			day: "numeric",
			year: "numeric",
		});
	}

	function getNextAction(a: Assignment): string {
		if (a.status === "Completed") return "Review";
		if (a.status === "In Progress") return "Continue";
		return "Start";
	}
</script>

<div class="px-8 py-10">
	<PageHeader title="My Assignments" subtitle="Everything assigned to you — content to review and tasks to complete." />

	<!-- Controls -->
	<div class="flex flex-wrap items-center gap-4 mb-8">
		<SearchInput
			value={searchValue}
			placeholder="Search assignments…"
			ariaLabel="Search assignments"
			oninput={v => { searchValue = v; page = 1; clearTimeout(searchTimer); searchTimer = setTimeout(() => (debouncedSearch = v), 300); }} />
		<FilterPills
			options={statusFilters}
			active={activeFilter}
			label="Status"
			ariaLabel="Filter assignments by status"
			onselect={v => { activeFilter = v; page = 1; }} />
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
								class="text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full {a.type ===
								"Content"
									? "bg-tertiary-container text-on-tertiary-container"
									: "bg-secondary-container text-on-secondary-container"}"
							>
								{a.type}
							</span>
							<StatusBadge
								status={getDisplayStatus(a) as any}
								label={isOverdue(a) ? `Overdue · ${daysOverdue(a)} days` : undefined} />
						</div>
					</div>

					<h3 class="font-display text-base font-semibold text-fg mb-2">
						{a.title ?? "Untitled assignment"}
					</h3>

					<div class="flex items-center gap-4 text-xs text-on-surface-variant mb-4">
						<span>Assigned {formatDate(a.createdAt)}</span>
						<span class={isOverdue(a) ? "text-error font-semibold" : ""}>
							Due {formatDate(a.dueDate)}
						</span>
					</div>

					<Button variant="secondary" onclick={() => {}}>
						{getNextAction(a)}
					</Button>
				</div>
			{/each}
		</div>
		{#if !isOverdueMode}
			<Pagination {page} limit={PAGE_SIZE} total={items.length} onPageChange={(p: number) => (page = p)} />
		{/if}
	{/if}
</div>
