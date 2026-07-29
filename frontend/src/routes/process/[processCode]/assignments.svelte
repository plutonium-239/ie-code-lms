<script lang="ts">
	import PageHeader from "@/lib/components/PageHeader.svelte";
	import SearchInput from "@/lib/components/SearchInput.svelte";
	import FilterPills from "@/lib/components/FilterPills.svelte";
	import StatusBadge from "@/lib/components/StatusBadge.svelte";
	import Button from "@/lib/components/Button.svelte";
	import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
	import { client } from "@/api/api-client";
	import { getAuth } from "@/stores/auth.svelte";
	import { searchParams } from "@/stores/router";
	import type { AssignmentSchema } from "@lms/shared/spec/assignment.spec";
	import type { z } from "zod";

	type Assignment = z.infer<typeof AssignmentSchema>;

	const auth = getAuth();
	const ctx = getProcessContext();
	const process = $derived(ctx.process()!);

	// Assignment data + UI state. `filtered` is a separate state (not derived) because applyFilters mutates it from an $effect on dependency change.
	let assignments = $state<Assignment[]>([]);
	let filtered = $state<Assignment[]>([]);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let searchValue = $state("");
	let activeFilter = $state("all");
	let refreshing = $state(false);

	const statusFilters = [
		{ value: "all", label: "All" },
		{ value: "Pending", label: "Pending" },
		{ value: "In Progress", label: "In Progress" },
		{ value: "Completed", label: "Completed" },
		{ value: "Overdue", label: "Overdue" },
	];

	// Read initial filter from URL search params
	$effect(() => {
		const urlStatus = searchParams.get("status") as string;
		if (urlStatus && statusFilters.some(f => f.label === urlStatus)) {
			activeFilter = urlStatus;
		}
	});

	// Initial assignment load on mount
	$effect(() => {
		void fetchAssignments();
	});

	// Load the current user's assignments for this process
	async function fetchAssignments() {
		loading = true;
		loadError = null;
		try {
			const res = await client.assignment.user.$get({
				param: { process_id: process.id, user_id: auth.user!.id },
				query: {},
			});
			if (res.status === 200) {
				assignments = res.data as Assignment[];
				applyFilters();
			} else {
				loadError = "Failed to load assignments.";
			}
		} catch {
			loadError = "Unable to reach the server.";
		} finally {
			loading = false;
		}
	}

	// Re-apply status + search filters whenever assignments, activeFilter, or searchValue change
	$effect(() => {
		applyFilters();
	});

	// Filter assignments by active status (including the computed "Overdue" filter) and then by search text
	function applyFilters() {
		let result = assignments;

		// Status filter
		if (activeFilter !== "all") {
			if (activeFilter === "Overdue") {
				const now = Date.now();
				result = result.filter(
					a =>
						(a.status === "Pending" || a.status === "In Progress") &&
						new Date(a.dueDate).getTime() < now,
				);
			} else {
				result = result.filter(a => a.status === activeFilter);
			}
		}

		// Search filter
		if (searchValue.trim()) {
			const q = searchValue.toLowerCase();
			result = result.filter(a => a.title?.toLowerCase().includes(q));
		}

		filtered = result;
	}

	// Re-fetch assignments and flag the refresh-in-progress state for the refresh button spinner
	async function handleRefresh() {
		refreshing = true;
		await fetchAssignments();
		refreshing = false;
	}

	// Whether an assignment is overdue: not completed and past its dueDate
	function isOverdue(a: Assignment): boolean {
		return (
			(a.status === "Pending" || a.status === "In Progress") &&
			new Date(a.dueDate).getTime() < Date.now()
		);
	}

	// Whole-day count of how far past dueDate an assignment is (only meaningful when isOverdue is true)
	function daysOverdue(a: Assignment): number {
		return Math.floor((Date.now() - new Date(a.dueDate).getTime()) / 86400000);
	}

	// Map an assignment to the CSS-facing lowercase status key used by StatusBadge, promoting overdue above the stored status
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

	// Map assignment status to the action button label (Start / Continue / Review)
	function getNextAction(a: Assignment): string {
		if (a.status === "Completed") return "Review";
		if (a.status === "In Progress") return "Continue";
		return "Start";
	}

	// Summary stats
	const total = $derived(assignments.length);
	const completedCount = $derived(assignments.filter(a => a.status === "Completed").length);
	const inProgressCount = $derived(assignments.filter(a => a.status === "In Progress").length);
	const overdueCount = $derived(assignments.filter(isOverdue).length);
	const completionPct = $derived(total > 0 ? Math.round((completedCount / total) * 100) : 0);

	const summarySegments = $derived(
		[
			{ label: "Completed", value: completedCount, color: "bg-primary" },
			{ label: "In Progress", value: inProgressCount, color: "bg-tertiary" },
			{ label: "Overdue", value: overdueCount, color: "bg-error" },
			{ label: "Pending", value: total - completedCount - inProgressCount - overdueCount, color: "bg-surface-container-highest" },
		].filter(s => s.value > 0),
	);
</script>

<div class="px-8 py-10">
	<PageHeader title="My Assignments" subtitle="Everything assigned to you — content to review and tasks to complete." />

	<!-- Controls -->
	<div class="flex flex-wrap items-center gap-4 mb-8">
		<SearchInput
			value={searchValue}
			placeholder="Search assignments…"
			ariaLabel="Search assignments"
			oninput={v => (searchValue = v)} />
		<FilterPills
			options={statusFilters}
			active={activeFilter}
			label="Status"
			ariaLabel="Filter assignments by status"
			onselect={v => (activeFilter = v)} />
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
				<p class="text-xs text-on-surface-variant">{completedCount} of {total} assignments completed</p>
			</div>

			<!-- Summary figure tiles -->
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

		<!-- Assignment list -->
		{#if filtered.length === 0}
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
			<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
				{#each filtered as a}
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
		{/if}
	{/if}
</div>
