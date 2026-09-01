<script lang="ts">
    import { userRoleValues } from "@lms/shared/enums";
    import type { BatchSpec } from "@lms/shared/spec/process.spec";
    import type { UserScopedToProcessSchema } from "@lms/shared/spec/user.spec";
    import { CalendarPlus, ChevronDown, KeyRound, UserPlus, Ban, CircleCheck } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Avatar from "@/lib/components/Avatar.svelte";
    import Button from "@/lib/components/Button.svelte";
    import FilterPills from "@/lib/components/FilterPills.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import Pagination from "@/lib/components/Pagination.svelte";
    import SearchInput from "@/lib/components/SearchInput.svelte";
    import SlidingDisplay from "@/lib/components/SlidingDisplay.svelte";
    import Tooltip from "@/lib/components/Tooltip.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import AddUserForm from "@/lib/user/AddUserForm.svelte";
    import AddUsersToBatchForm from "@/lib/user/AddUsersToBatchForm.svelte";
    import BatchForm from "@/lib/user/BatchForm.svelte";
    import { getAuth } from "@/stores/auth.svelte";

    type User = z.infer<typeof UserScopedToProcessSchema>;
    type Batch = z.infer<typeof BatchSpec>;
    type Role = (typeof userRoleValues)[number];

    const auth = getAuth();
    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const isAdmin = $derived(auth.roles[process.id] === "Admin");

    const PAGE_SIZE = 20;

    // User list + UI state
    let items = $state<User[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);

    let searchValue = $state("");
    let activeRole = $state("all");
    let page = $state(1);
    let showAddUser = $state(false);
    let actioningId = $state<string | null>(null);

    // Action modal — shared by reset-password and block/unblock, with confirm + result phases
    let actionModal = $state<{
        type: "reset" | "block" | "unblock";
        user: User;
        phase: "confirm" | "result";
        result?: { success: boolean; token?: string; message: string };
    } | null>(null);

    // Batches list + modal state
    let batches = $state<Batch[]>([]);
    let batchesLoading = $state(true);
    let batchesError = $state<string | null>(null);
    let showBatchForm = $state(false);
    let addingToBatch = $state<Batch | null>(null);
    let expandedBatch = $state<string | null>(null);
    let batchTrainees = $state<Record<string, User[]>>({});
    let batchTraineesLoading = $state<Record<string, boolean>>({});

    // Debounced search — the fetch $effect watches debouncedSearch, but the debounce itself is event-driven (onSearch)
    let debouncedSearch = $state("");
    let searchTimer: ReturnType<typeof setTimeout> | undefined;

    const roleFilters = [{ value: "all", label: "All" }, ...userRoleValues.map(v => ({ value: v, label: v }))];

    const ROLE_STYLES: Record<Role, string> = {
        Admin: "bg-error-container text-on-error-container",
        Trainer: "bg-tertiary-container text-on-tertiary-container",
        Trainee: "bg-secondary-container text-on-secondary-container",
    };

    function formatDate(iso: string): string {
        return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    // Open the action modal in the confirm phase
    function openAction(type: "reset" | "block" | "unblock", u: User) {
        actionModal = { type, user: u, phase: "confirm" };
    }

    // Execute the confirmed action, then transition to the result phase
    async function executeAction() {
        if (!actionModal) return;
        const { type, user } = actionModal;
        actioningId = user.id;
        actionModal = { ...actionModal, phase: "result", result: { success: false, message: "" } };
        try {
            if (type === "reset") {
                const res = await client.auth.forgotPassword.$post({ json: { empId: user.empId } });
                if (res.status === 200) {
                    const token = (res.data as { token: string }).token;
                    actionModal = {
                        ...actionModal!,
                        phase: "result",
                        result: { success: true, token, message: "Reset token generated." },
                    };
                } else {
                    actionModal = {
                        ...actionModal!,
                        phase: "result",
                        result: { success: false, message: "Failed to generate reset token." },
                    };
                }
            } else {
                const res = await client.process.users.block.$patch({
                    param: { process_id: process.id, user_id: user.id },
                    json: { action: type === "block" ? "block" : "unblock" },
                });
                if (res.status === 204) {
                    items = items.map(i => (i.id === user.id ? { ...i, isBlocked: type === "block" } : i));
                    actionModal = {
                        ...actionModal!,
                        phase: "result",
                        result: {
                            success: true,
                            message: `${user.name} ${type === "block" ? "blocked" : "unblocked"}.`,
                        },
                    };
                } else {
                    actionModal = {
                        ...actionModal!,
                        phase: "result",
                        result: { success: false, message: "Failed to update block status." },
                    };
                }
            }
        } catch {
            actionModal = {
                ...actionModal!,
                phase: "result",
                result: { success: false, message: "Unable to reach the server." },
            };
        } finally {
            actioningId = null;
        }
    }

    $effect(() => {
        void fetchUsers();
    });

    async function fetchUsers() {
        loading = true;
        loadError = null;
        try {
            const res = await client.user.process.$get({
                param: { process_id: process.id },
                query: {
                    page,
                    limit: PAGE_SIZE,
                    ...(debouncedSearch.trim() && { query: debouncedSearch.trim() }),
                    ...(activeRole !== "all" && { role: activeRole as Role }),
                },
            });
            if (res.status === 200) items = res.data as User[];
            else loadError = "Failed to load users.";
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    // Batches are how Trainees enter a process; fetch alongside the user list
    async function fetchBatches() {
        batchesLoading = true;
        batchesError = null;
        try {
            const res = await client.process.batch.$get({ param: { process_id: process.id } });
            if (res.status === 200) batches = res.data as Batch[];
            else batchesError = "Failed to load batches.";
        } catch {
            batchesError = "Unable to reach the server.";
        } finally {
            batchesLoading = false;
        }
    }

    // Lazy-load trainees for a batch when its card is expanded
    async function fetchBatchTrainees(batchId: string) {
        if (batchTrainees[batchId] || batchTraineesLoading[batchId]) return;
        batchTraineesLoading[batchId] = true;
        try {
            const res = await client.user.process.$get({
                param: { process_id: process.id },
                query: { batch_id: batchId, role: "Trainee", limit: 9999 },
            });
            if (res.status === 200) batchTrainees[batchId] = res.data as User[];
        } catch {
            // Non-critical
        } finally {
            batchTraineesLoading[batchId] = false;
        }
    }

    $effect(() => {
        void fetchBatches();
    });
</script>

<svelte:head>
    <title>Users — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <PageHeader
        title="Users"
        subtitle="Everyone enrolled in {process.name}. Search by name, email, or employee ID, and filter by their role within this Process."
    />

    <div class="flex flex-wrap items-center gap-4 mb-6">
        <SearchInput
            value={searchValue}
            placeholder="Search name, email, emp ID…"
            ariaLabel="Search users"
            oninput={v => {
                searchValue = v;
                page = 1;
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => (debouncedSearch = v), 300);
            }}
        />
        <FilterPills
            options={roleFilters}
            active={activeRole}
            label="Role"
            ariaLabel="Filter by role"
            onselect={v => {
                activeRole = v;
                page = 1;
            }}
        />
        <div class="ml-auto flex items-center gap-2">
            <Button onclick={() => (showAddUser = true)}>
                <UserPlus size={16} />
                Add User
            </Button>
        </div>
    </div>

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
    {:else if items.length === 0}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">No users match your filters.</p>
        </div>
    {:else}
        <!-- : Users table -->
        {@render userTable(items)}
        <Pagination {page} limit={PAGE_SIZE} total={items.length} onPageChange={(p: number) => (page = p)} />
    {/if}

    <!-- : Batches — Trainees enter a process through a batch -->
    <div class="mt-12">
        <div class="flex items-center justify-between mb-6">
            <div>
                <h2 class="font-display text-xl font-bold text-fg">Batches</h2>
                <p class="text-sm text-on-surface-variant mt-1">
                    Trainees are added through batches. Each batch enrolls users into {process.name} with a role.
                </p>
            </div>
            <Button onclick={() => (showBatchForm = true)}>
                <CalendarPlus size={16} />
                Create Batch
            </Button>
        </div>

        {#if batchesLoading}
            <div class="space-y-4">
                {#each Array(2) as _}
                    <div class="h-20 bg-surface-container rounded-md animate-pulse"></div>
                {/each}
            </div>
        {:else if batchesError}
            <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
                {batchesError}
            </div>
        {:else if batches.length === 0}
            <div class="bg-surface-container rounded-md p-10 text-center">
                <p class="text-sm text-on-surface-variant">No batches yet. Create one to start adding trainees.</p>
            </div>
        {:else}
            <div class="space-y-4">
                {#each batches as b (b.id)}
                    {@const isBatchExpanded = expandedBatch === b.id}
                    <div
                        class="bg-surface-container border border-outline-variant rounded-md hover:bg-surface-container-highest group {isBatchExpanded &&
                            'bg-surface-container-high'}"
                    >
                        <!-- : Batch card header — toggle button + action button as siblings -->
                        <button
                            type="button"
                            class="p-5 flex items-center justify-between gap-4 cursor-pointer w-full"
                            onclick={() => {
                                expandedBatch = isBatchExpanded ? null : b.id;
                                if (isBatchExpanded) void fetchBatchTrainees(b.id);
                            }}
                        >
                            <div class="flex items-center gap-3 text-left">
                                <ChevronDown
                                    size={20}
                                    class="text-on-surface-variant group-hover:text-tertiary shrink-0 transition-transform {isBatchExpanded &&
                                        'rotate-180 text-tertiary'}"
                                />
                                <div class="min-w-0">
                                    <h3 class="font-display text-base font-semibold text-fg truncate">{b.name}</h3>
                                    <p class="text-xs text-on-surface-variant mt-0.5">
                                        {b.startDate ? `Starts ${formatDate(b.startDate)}` : "No start date"} · {b.userCount}
                                        trainee{b.userCount === 1 ? "" : "s"}
                                    </p>
                                </div>
                            </div>
                            <Button
                                variant="secondary"
                                onclick={e => {
                                    e.stopPropagation();
                                    addingToBatch = b;
                                }}
                            >
                                <UserPlus size={16} />
                                Add Trainee
                            </Button>
                        </button>

                        <SlidingDisplay expanded={isBatchExpanded} orientation="vertical">
                            <div class="border-t border-outline-variant">
                                {#if batchTraineesLoading[b.id]}
                                    <div class="divide-y divide-outline-variant">
                                        {#each Array(3) as _}
                                            <div class="h-14 bg-surface-container-high/40 animate-pulse"></div>
                                        {/each}
                                    </div>
                                {:else if batchTrainees[b.id]?.length === 0}
                                    <div class="p-8 text-center">
                                        <p class="text-sm text-on-surface-variant">No trainees in this batch yet.</p>
                                    </div>
                                {:else}
                                    {@render userTable(batchTrainees[b.id] ?? [])}
                                {/if}
                            </div>
                        </SlidingDisplay>
                    </div>
                {/each}
            </div>
        {/if}
    </div>

    {#if showAddUser}
        <AddUserForm processId={process.id} onClose={() => (showAddUser = false)} onSaved={fetchUsers} />
    {/if}

    {#if showBatchForm}
        <BatchForm
            processId={process.id}
            onClose={() => (showBatchForm = false)}
            onSaved={async () => {
                await fetchBatches();
            }}
        />
    {/if}

    {#if addingToBatch}
        <AddUsersToBatchForm
            batchId={addingToBatch.id}
            batchName={addingToBatch.name}
            processId={process.id}
            alreadyEnrolledIds={(batchTrainees[addingToBatch.id] ?? []).map(u => u.id)}
            onClose={() => (addingToBatch = null)}
            onSaved={async () => {
                await Promise.all([fetchUsers(), fetchBatches(), fetchBatchTrainees(addingToBatch!.id)]);
            }}
        />
    {/if}

    {#if actionModal}
        <div
            class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
            onclick={() => (actionModal = null)}
            onkeydown={e => {
                if (e.key === "Escape") actionModal = null;
            }}
            role="presentation"
        >
            <div
                class="w-full max-w-md bg-surface-container border border-outline-variant rounded-md p-6"
                onclick={e => e.stopPropagation()}
                onkeydown={() => {}}
                role="dialog"
                aria-modal="true"
                aria-labelledby="action-modal-title"
                tabindex="-1"
            >
                <div class="flex items-center justify-between mb-4">
                    <h3 id="action-modal-title" class="font-display text-lg font-bold text-fg">
                        {#if actionModal.type === "reset"}
                            Reset Password
                        {:else if actionModal.type === "block"}
                            Block User
                        {:else}
                            Unblock User
                        {/if}
                    </h3>
                    <button
                        class="text-on-surface-variant hover:text-fg cursor-pointer"
                        onclick={() => (actionModal = null)}
                        aria-label="Close"
                    >
                        <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                        >
                            <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {#if actionModal.phase === "confirm"}
                    <!-- : Confirm phase — ask before executing -->
                    <p class="text-sm text-on-surface-variant mb-6">
                        {#if actionModal.type === "reset"}
                            Generate a password reset token for <strong class="text-fg">{actionModal.user.name}</strong>
                            ({actionModal.user.empId})? The token will expire in 10 minutes and must be shared with the
                            user.
                        {:else if actionModal.type === "block"}
                            Block <strong class="text-fg">{actionModal.user.name}</strong> ({actionModal.user.empId})
                            from this process? They will lose access immediately.
                        {:else}
                            Unblock <strong class="text-fg">{actionModal.user.name}</strong> ({actionModal.user.empId})?
                            They will regain access to this process.
                        {/if}
                    </p>
                    <div class="flex justify-end gap-3">
                        <Button type="button" variant="ghost" onclick={() => (actionModal = null)}>Cancel</Button>
                        <Button
                            type="button"
                            onclick={() => {
                                void executeAction();
                            }}
                        >
                            {actionModal.type === "reset"
                                ? "Generate Token"
                                : actionModal.type === "block"
                                  ? "Block"
                                  : "Unblock"}
                        </Button>
                    </div>
                {:else if actionModal.phase === "result" && actionModal.result}
                    <!-- : Result phase — show outcome -->
                    {#if actionModal.result.success}
                        {#if actionModal.type === "reset" && actionModal.result.token}
                            <p class="text-sm text-on-surface-variant mb-4">
                                Share this reset token with <strong class="text-fg">{actionModal.user.name}</strong>.
                                They can use it on the login page's "Reset Password" flow. The token expires in 10
                                minutes.
                            </p>
                            <!-- : Large number-board display for the PIN -->
                            <div class="bg-surface-container-high rounded-md p-6 mb-4">
                                <div class="flex justify-center gap-3">
                                    {#each actionModal.result.token.split("") as digit (digit)}
                                        <div
                                            class="w-14 h-16 grid place-items-center bg-surface-container-lowest border-2 border-primary rounded-md"
                                        >
                                            <span class="font-display text-3xl font-bold text-primary">{digit}</span>
                                        </div>
                                    {/each}
                                </div>
                            </div>
                            <div class="flex justify-end">
                                <Button
                                    variant="secondary"
                                    onclick={() => {
                                        if (actionModal?.result?.token) {
                                            navigator.clipboard.writeText(actionModal.result.token);
                                            toast.success({ description: "Token copied to clipboard." });
                                        }
                                    }}
                                >
                                    Copy Token
                                </Button>
                            </div>
                        {:else}
                            <p class="text-sm text-success mb-6">{actionModal.result.message}</p>
                            <div class="flex justify-end">
                                <Button variant="secondary" onclick={() => (actionModal = null)}>Done</Button>
                            </div>
                        {/if}
                    {:else}
                        <p class="text-sm text-error mb-6">{actionModal.result.message}</p>
                        <div class="flex justify-end">
                            <Button variant="secondary" onclick={() => (actionModal = null)}>Close</Button>
                        </div>
                    {/if}
                {/if}
            </div>
        </div>
    {/if}
</div>

{#snippet userTable(users: User[])}
    <div class="bg-surface-container border-y border-outline-variant overflow-x-auto">
        <table class="w-full text-sm">
            <thead>
                <tr
                    class="text-left text-xs uppercase tracking-wider text-on-surface-variant border-b border-outline-variant"
                >
                    <th class="py-3 px-3 font-semibold">User</th>
                    <th class="py-3 px-3 font-semibold">Email</th>
                    <th class="py-3 px-3 font-semibold">Role</th>
                    <th class="py-3 px-3 font-semibold">Permissions</th>
                    <th class="py-3 px-3 font-semibold">Joined</th>
                    {#if isAdmin}
                        <th class="py-3 px-3 font-semibold text-right">Actions</th>
                    {/if}
                </tr>
            </thead>
            <tbody>
                {#each users as u (u.id)}
                    <tr
                        class="border-b border-outline-variant nth-last-[2]:border-b-0 transition-colors hover:bg-surface-container-highest duration-75"
                    >
                        <td class="py-3 pl-3 pr-4 align-center">
                            <div class="flex items-center gap-3 min-w-0">
                                <Avatar name={u.name} />
                                <div class="min-w-0">
                                    <p class="text-sm font-semibold text-fg truncate">{u.name}</p>
                                    <p class="text-xs text-on-surface-variant truncate">
                                        {u.empId}{#if u.mobileNumber}
                                            · {u.mobileNumber}{/if}
                                    </p>
                                </div>
                            </div>
                        </td>
                        <td class="py-3 px-4 align-center">
                            <span class="text-on-surface truncate">{u.email ?? "—"}</span>
                        </td>
                        <td class="py-3 px-4 align-center whitespace-nowrap">
                            <span
                                class="inline-flex items-center text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full {ROLE_STYLES[
                                    u.role
                                ]}"
                            >
                                {u.role}
                            </span>
                            {#if u.isBlocked}
                                <span
                                    class="ml-1 inline-flex items-center text-xs font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-error-container text-on-error-container"
                                >
                                    Blocked
                                </span>
                            {/if}
                        </td>
                        <td class="py-3 px-4 align-center">
                            {#if u.permissions && u.permissions.length > 0}
                                <div class="flex flex-wrap gap-1">
                                    {#each u.permissions as perm (perm)}
                                        <span
                                            class="inline-flex items-center text-[11px] font-medium px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant"
                                        >
                                            {perm}
                                        </span>
                                    {/each}
                                </div>
                            {:else}
                                <span class="text-xs text-on-surface-variant">—</span>
                            {/if}
                        </td>
                        <td class="py-3 px-4 align-center whitespace-nowrap text-on-surface-variant">
                            {formatDate(u.createdAt)}
                        </td>
                        {#if isAdmin}
                            <td class="py-3 px-4 align-center z-10">
                                <div class="flex items-center justify-end gap-1">
                                    <Tooltip tooltipText="Reset password" position="top">
                                        <Button
                                            variant="ghost"
                                            class="hover:text-primary p-1.5!"
                                            onclick={() => openAction("reset", u)}
                                            disabled={actioningId === u.id}
                                            aria-label="Reset password for {u.name}"
                                        >
                                            <KeyRound size={16} />
                                        </Button>
                                    </Tooltip>
                                    {#if u.role !== "Admin"}
                                        <Tooltip tooltipText={u.isBlocked ? "Unblock" : "Block"} position="top">
                                            <Button
                                                variant="ghost"
                                                class="hover:text-error p-1.5!"
                                                onclick={() => openAction(u.isBlocked ? "unblock" : "block", u)}
                                                disabled={actioningId === u.id}
                                                aria-label={u.isBlocked ? "Unblock {u.name}" : "Block {u.name}"}
                                            >
                                                {#if u.isBlocked}
                                                    <CircleCheck size={16} />
                                                {:else}
                                                    <Ban size={16} />
                                                {/if}
                                            </Button>
                                        </Tooltip>
                                    {/if}
                                </div>
                            </td>
                        {/if}
                    </tr>
                {/each}
            </tbody>
        </table>
    </div>
{/snippet}
