<script lang="ts">
	import PageHeader from "@/lib/components/PageHeader.svelte";
	import SearchInput from "@/lib/components/SearchInput.svelte";
	import FilterPills from "@/lib/components/FilterPills.svelte";
	import Button from "@/lib/components/Button.svelte";
	import Avatar from "@/lib/components/Avatar.svelte";
	import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
	import AddUserForm from "@/lib/user/AddUserForm.svelte";
	import { client } from "@/api/api-client";
	import { userRoleValues } from "@lms/shared/enums";
	import type { UserWithRoleSchema } from "@lms/shared/spec/user.spec";
	import type { z } from "zod";

	type User = z.infer<typeof UserWithRoleSchema>;
	type Role = (typeof userRoleValues)[number];

	const ctx = getProcessContext();
	const process = $derived(ctx.process()!);

	// User list + UI state
	let items = $state<User[]>([]);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let refreshing = $state(false);

	let searchValue = $state("");
	let activeRole = $state("all");
	let showAddUser = $state(false);

	const roleFilters = [{ value: "all", label: "All" }, ...userRoleValues.map(v => ({ value: v, label: v }))];

	// Role → badge color tokens
	const ROLE_STYLES: Record<Role, string> = {
		Admin: "bg-error-container text-on-error-container",
		Trainer: "bg-tertiary-container text-on-tertiary-container",
		Trainee: "bg-secondary-container text-on-secondary-container",
	};

	const roleCounts = $derived.by(() => {
		const counts: Record<string, number> = { Admin: 0, Trainer: 0, Trainee: 0 };
		for (const u of items) counts[u.role] = (counts[u.role] ?? 0) + 1;
		return counts;
	});

	// Users after role + search filters are applied client-side
	const filtered = $derived.by(() => {
		const q = searchValue.trim().toLowerCase();
		return items.filter(u => {
			if (activeRole !== "all" && u.role !== activeRole) return false;
			if (!q) return true;
			return (
				u.name.toLowerCase().includes(q) ||
				u.empId.toLowerCase().includes(q) ||
				(u.email ?? "").toLowerCase().includes(q)
			);
		});
	});

	function formatDate(iso: string): string {
		return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
	}

	async function fetchUsers() {
		loading = true;
		loadError = null;
		try {
			const res = await client.user.process.$get({
				param: { process_id: process.id },
				query: { limit: 9999 },
			});
			if (res.status === 200) items = res.data as User[];
			else loadError = "Failed to load users.";
		} catch {
			loadError = "Unable to reach the server.";
		} finally {
			loading = false;
		}
	}

	async function handleRefresh() {
		refreshing = true;
		await fetchUsers();
		refreshing = false;
	}

	$effect(() => {
		void fetchUsers();
	});
</script>

<svelte:head>
	<title>Users — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
	<PageHeader
		title="Users"
		subtitle="Everyone enrolled in {process.name}. Search by name, email, or employee ID, and filter by their role within this Process." />

	<div class="flex flex-wrap items-center gap-4 mb-6">
		<SearchInput
			value={searchValue}
			placeholder="Search name, email, emp ID…"
			ariaLabel="Search users"
			oninput={v => (searchValue = v)} />
		<FilterPills
			options={roleFilters}
			active={activeRole}
			label="Role"
			ariaLabel="Filter by role"
			onselect={v => (activeRole = v)} />
		<div class="ml-auto flex items-center gap-2">
			<Button variant="secondary" onclick={handleRefresh} disabled={refreshing}>
				{refreshing ? "Refreshing…" : "Refresh"}
			</Button>
			<Button onclick={() => (showAddUser = true)}>Add User</Button>
		</div>
	</div>

	<p class="text-xs text-on-surface-variant mb-6">
		Showing {filtered.length} of {items.length} user{items.length === 1 ? "" : "s"}
		· {roleCounts.Admin} Admin, {roleCounts.Trainer} Trainer, {roleCounts.Trainee} Trainee
	</p>

	{#if loading}
		<div class="bg-surface-container border border-outline-variant rounded-md divide-y divide-outline-variant">
			{#each Array(6) as _}
				<div class="h-16 bg-surface-container-high/40 animate-pulse"></div>
			{/each}
		</div>
	{:else if loadError}
		<div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
			{loadError}
		</div>
	{:else if filtered.length === 0}
		<div class="bg-surface-container rounded-md p-10 text-center">
			<p class="text-sm text-on-surface-variant">
				{items.length === 0 ? "No users enrolled in this Process yet." : "No users match your filters."}
			</p>
		</div>
	{:else}
		<!-- : User table — header hidden on small screens, rows collapse to stacked cards -->
		<div class="bg-surface-container border border-outline-variant rounded-md overflow-hidden">
			<div class="hidden md:grid grid-cols-[2fr_1.5fr_1fr_1.5fr_1fr] gap-4 px-6 py-3 text-xs font-semibold uppercase tracking-wider text-on-surface-variant border-b border-outline-variant">
				<span>User</span>
				<span>Email</span>
				<span>Role</span>
				<span>Permissions</span>
				<span>Joined</span>
			</div>
			<div class="divide-y divide-outline-variant">
				{#each filtered as u (u.id)}
					<div class="grid grid-cols-1 md:grid-cols-[2fr_1.5fr_1fr_1.5fr_1fr] gap-x-4 gap-y-2 px-6 py-4 items-center hover:bg-surface-container-high/60 transition-colors">
						<div class="flex items-center gap-3 min-w-0">
							<Avatar name={u.name} />
							<div class="min-w-0">
								<p class="text-sm font-semibold text-fg truncate">{u.name}</p>
								<p class="text-xs text-on-surface-variant truncate">{u.empId}{#if u.mobileNumber} · {u.mobileNumber}{/if}</p>
							</div>
						</div>
						<div class="min-w-0">
							<p class="text-sm text-on-surface truncate">{u.email ?? "—"}</p>
						</div>
						<div>
							<span class="inline-flex items-center text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full whitespace-nowrap {ROLE_STYLES[u.role]}">
								{u.role}
							</span>
						</div>
						<div class="min-w-0">
							{#if u.permissions && u.permissions.length > 0}
								<div class="flex flex-wrap gap-1">
									{#each u.permissions as perm (perm)}
										<span class="inline-flex items-center text-[11px] font-medium px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant">
											{perm}
										</span>
									{/each}
								</div>
							{:else}
								<span class="text-xs text-on-surface-variant">—</span>
							{/if}
						</div>
						<div>
							<p class="text-xs text-on-surface-variant">{formatDate(u.createdAt)}</p>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	{#if showAddUser}
		<AddUserForm processId={process.id} onClose={() => (showAddUser = false)} onSaved={fetchUsers} />
	{/if}
</div>
