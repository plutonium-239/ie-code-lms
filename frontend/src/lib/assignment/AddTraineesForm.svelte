<script lang="ts">
    import type { UserScopedToProcessSchema } from "@lms/shared/spec/user.spec";
    import { untrack } from "svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    type User = z.infer<typeof UserScopedToProcessSchema>;

    type Props = {
        metaAssignmentId: string;
        processId: string;
        alreadyAssignedIds: string[];
        onClose: () => void;
        onSaved: () => Promise<void>;
    };

    let { metaAssignmentId, processId, alreadyAssignedIds, onClose, onSaved }: Props = $props();

    let selectedIds = $state<string[]>([]);
    let users = $state<User[]>([]);
    let loading = $state(false);
    let submitting = $state(false);
    let userSearch = $state("");

    // Users not already assigned to this assignment
    const availableUsers = $derived(users.filter(u => !alreadyAssignedIds.includes(u.id)));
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

    const formValid = $derived(selectedIds.length > 0);

    async function fetchUsers() {
        loading = true;
        try {
            const res = await client.user.process.$get({ param: { process_id: processId }, query: { limit: 9999 } });
            if (res.status === 200) users = (res.data as User[]).filter(u => u.role === "Trainee");
        } catch {
            // Non-critical
        } finally {
            loading = false;
        }
    }

    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!formValid) return;
        submitting = true;
        try {
            const res = await client.assignment.assign.$post({ json: { metaAssignmentId, traineeIds: selectedIds } });
            if (res.status === 201) {
                toast.success({
                    description: `Added ${selectedIds.length} trainee${selectedIds.length === 1 ? "" : "s"}.`,
                });
                onClose();
                await onSaved();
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

    untrack(() => {
        void fetchUsers();
    });
</script>

<div
    class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
    onclick={onClose}
    onkeydown={e => {
        if (e.key === "Escape") onClose();
    }}
    role="presentation"
>
    <div
        class="w-full max-w-md max-h-[80vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
        onclick={e => e.stopPropagation()}
        onkeydown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-trainees-title"
        tabindex="-1"
    >
        <div class="flex items-center justify-between mb-6">
            <h3 id="add-trainees-title" class="font-display text-lg font-bold text-fg">Add Trainees</h3>
            <button class="text-on-surface-variant hover:text-fg cursor-pointer" onclick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>

        <form class="space-y-4" onsubmit={handleSubmit}>
            <div>
                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    Select trainees ({selectedIds.length} selected)
                </span>
                <TextInput id="add-trainee-search" placeholder="Search trainees…" bind:value={userSearch} />
                {#if loading}
                    <div class="mt-2 space-y-1.5">
                        {#each Array(3) as _}
                            <div class="h-9 bg-surface-container-high rounded animate-pulse"></div>
                        {/each}
                    </div>
                {:else if filteredUsers.length === 0}
                    <p class="text-xs text-on-surface-variant mt-2">
                        {availableUsers.length === 0
                            ? "All trainees are already assigned."
                            : "No trainees match your search."}
                    </p>
                {:else}
                    <div
                        class="mt-2 max-h-64 overflow-y-auto border border-outline-variant rounded-md divide-y divide-outline-variant"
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
                {/if}
                {#if !formValid}
                    <p class="text-xs text-error mt-1.5">Select at least one trainee.</p>
                {/if}
            </div>

            <div class="flex justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
                <Button type="submit" disabled={submitting || !formValid}>
                    {submitting
                        ? "Adding…"
                        : `Add ${selectedIds.length || ""} trainee${selectedIds.length === 1 ? "" : "s"}`.trim()}
                </Button>
            </div>
        </form>
    </div>
</div>
