<script lang="ts">
    import type { UserSchema } from "@lms/shared/spec/user.spec";
    import { UserPlus } from "@lucide/svelte";
    import type { z } from "zod";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { debounce } from "@/utils";

    type LookupUser = z.infer<typeof UserSchema>;

    type Props = {
        batchId: string;
        batchName: string;
        processId: string;
        alreadyEnrolledIds: string[];
        onClose: () => void;
        onSaved: () => Promise<void>;
    };

    let { batchId, batchName, processId, alreadyEnrolledIds, onClose, onSaved }: Props = $props();

    // Search state — debounced lookup across all users (not just process-enrolled)
    let searchQuery = $state("");
    let searchResults = $state<LookupUser[]>([]);
    let searching = $state(false);
    let enrolling = $state(false);
    let searchTimer: ReturnType<typeof setTimeout> | undefined;

    // Inline create-user form — shown when search yields no matches
    let showCreateForm = $state(false);
    let createForm = $state({ name: "", empId: "", email: "", mobileNumber: "" });
    let creating = $state(false);
    let empIdStatus = $state<"idle" | "checking" | "available" | "taken">("idle");
    let empIdTimer: ReturnType<typeof setTimeout> | undefined;

    const nameSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Full name is required."));
    const empIdSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Employee ID is required."));
    const emailSchema = zMini
        .string()
        .check(zMini.refine(v => !v || zMini.email().safeParse(v).success, "Enter a valid email address."));

    let createInvalid = $state({ name: false, empId: false, email: false });

    const createFormValid = $derived(
        !createInvalid.name &&
            !createInvalid.empId &&
            !createInvalid.email &&
            createForm.name.trim() !== "" &&
            createForm.empId.trim() !== "" &&
            empIdStatus === "available",
    );

    // Search results excluding already-enrolled users
    const selectableResults = $derived(searchResults.filter(u => !alreadyEnrolledIds.includes(u.id)));

    // Debounced search via the system-wide lookup endpoint
    async function handleSearch(v: string) {
        if (!v.trim()) {
            searchResults = [];
            showCreateForm = false;
            return;
        }
        searching = true;
        try {
            const res = await client.user.lookup.$get({ query: { query: v.trim(), limit: 10 } });
            if (res.status === 200) searchResults = res.data as LookupUser[];
        } catch {
            // Non-critical
        } finally {
            searching = false;
        }
    }
    $effect(() => debounce(handleSearch, 300));

    // Enroll a single existing user into the batch as a Trainee
    async function enrollUser(userId: string, userName: string) {
        enrolling = true;
        try {
            const res = await client.process.users.$post({
                param: { batch_id: batchId },
                json: { enrollments: [{ userId, role: "Trainee" }] },
            });
            if (res.status === 201) {
                toast.success({ description: `${userName} added to ${batchName}.` });
                onClose();
                await onSaved();
            } else {
                toast.error({ description: (res.data as { message?: string })?.message ?? "Failed to add trainee." });
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            enrolling = false;
        }
    }

    // Debounced empId availability check — same pattern as AddUserForm
    function handleEmpIdInput(v: string) {
        clearTimeout(empIdTimer);
        const empId = v.trim();
        if (!empId) {
            empIdStatus = "idle";
            return;
        }
        empIdStatus = "checking";
        empIdTimer = setTimeout(async () => {
            try {
                const res = await client.user.empid.$get({ query: { empId } });
                empIdStatus = res.status === 200 && res.data.available ? "available" : "taken";
            } catch {
                empIdStatus = "idle";
            }
        }, 400);
    }

    // Register a new user and immediately enroll them in the batch
    async function handleCreate() {
        if (!createFormValid) return;
        creating = true;
        try {
            const registerRes = await client.auth.register.$post({
                json: {
                    name: createForm.name.trim(),
                    empId: createForm.empId.trim(),
                    email: createForm.email.trim() || null,
                    mobileNumber: createForm.mobileNumber.trim() || undefined,
                },
            });
            if (registerRes.status === 409) {
                toast.error({
                    description: (registerRes.data as { message?: string }).message ?? "Employee ID already exists.",
                });
                return;
            }
            if (registerRes.status !== 201) {
                toast.error({ description: "Failed to create the user." });
                return;
            }
            const enrollRes = await client.process.users.$post({
                param: { batch_id: batchId },
                json: { enrollments: [{ userId: registerRes.data.id, role: "Trainee" }] },
            });
            if (enrollRes.status === 201) {
                toast.success({ description: `${createForm.name.trim()} registered and added to ${batchName}.` });
                onClose();
                await onSaved();
            } else {
                toast.error({ description: "User created, but could not be added to the batch." });
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            creating = false;
        }
    }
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
        class="w-full max-w-md max-h-[85vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
        onclick={e => e.stopPropagation()}
        onkeydown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-trainees-title"
        tabindex="-1"
    >
        <div class="flex items-center justify-between mb-6">
            <h3 id="add-trainees-title" class="font-display font-semibold text-lg text-fg">
                Add Trainee to <span class="text-secondary font-bold">{batchName}</span>
            </h3>
            <button class="text-on-surface-variant hover:text-fg cursor-pointer" onclick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>

        <div class="space-y-4">
            <!-- : Search — system-wide lookup by name, email, or emp ID -->
            <div class="[--anchor-name:batchforminput]">
                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    Search by emp ID, name, or email
                </span>
                <TextInput
                    id="add-trainee-search"
                    placeholder="Type an emp ID to find or create a trainee…"
                    bind:value={searchQuery}
                />
            </div>

            {#if searching}
                <div class="mt-2 space-y-1.5">
                    {#each Array(3) as _}
                        <div class="h-9 bg-surface-container-high rounded animate-pulse"></div>
                    {/each}
                </div>
            {:else if searchQuery.trim() && selectableResults.length === 0 && !showCreateForm}
                <!-- : No matches — offer to create a new user -->
                <div class="mt-2 border border-outline-variant rounded-md p-3">
                    <p class="text-xs text-on-surface-variant mb-2">No users match "{searchQuery.trim()}".</p>
                    <Button
                        type="button"
                        variant="secondary"
                        onclick={() => {
                            createForm.empId = searchQuery.trim();
                            showCreateForm = true;
                            if (createForm.empId) handleEmpIdInput(createForm.empId);
                        }}
                    >
                        <UserPlus size={16} />
                        Create new trainee{#if searchQuery.trim()}
                            with emp ID {searchQuery.trim()}{/if}
                    </Button>
                </div>
            {:else if selectableResults.length > 0}
                <div
                    class="mt-2 max-h-48 overflow-y-auto border border-outline-variant rounded-md divide-y divide-outline-variant"
                >
                    {#each selectableResults as u (u.id)}
                        <button
                            type="button"
                            disabled={enrolling}
                            class="flex items-center gap-2 w-full px-3 py-2 text-left cursor-pointer hover:bg-surface-container-high disabled:opacity-50"
                            onclick={() => {
                                void enrollUser(u.id, u.name);
                            }}
                        >
                            <span class="flex-1 min-w-0">
                                <span class="block text-sm text-on-surface truncate">{u.name}</span>
                                <span class="block text-xs text-on-surface-variant truncate"
                                    >{u.empId} · {u.email ?? "—"}</span
                                >
                            </span>
                            <UserPlus size={14} class="shrink-0 text-on-surface-variant" />
                        </button>
                    {/each}
                </div>
                {#if searchResults.length > selectableResults.length}
                    <p class="text-xs text-on-surface-variant mt-1">
                        {searchResults.length - selectableResults.length} user{searchResults.length -
                            selectableResults.length ===
                        1
                            ? ""
                            : "s"} already in this batch.
                    </p>
                {/if}
            {/if}

            <!-- : Inline create-user form — shown when search yields no matches -->
            {#if showCreateForm}
                <div class="border border-outline-variant rounded-md p-4 space-y-3 bg-surface-container-low">
                    <span class="block text-sm font-semibold text-fg">Create New Trainee</span>
                    <TextInput
                        id="create-trainee-name"
                        label="Full Name"
                        required
                        bind:value={createForm.name}
                        schema={nameSchema}
                        bind:invalid={createInvalid.name}
                    />
                    <TextInput
                        id="create-trainee-empid"
                        label="Employee ID"
                        required
                        uppercase
                        bind:value={createForm.empId}
                        schema={empIdSchema}
                        bind:invalid={createInvalid.empId}
                        oninput={handleEmpIdInput}
                    />
                    {#if empIdStatus === "checking"}
                        <p class="text-xs text-on-surface-variant">Checking availability…</p>
                    {:else if empIdStatus === "available"}
                        <p class="text-xs text-success">Employee ID is available.</p>
                    {:else if empIdStatus === "taken"}
                        <p class="text-xs text-error">This Employee ID is already registered.</p>
                    {/if}
                    <TextInput
                        id="create-trainee-email"
                        type="email"
                        label="Email"
                        placeholder="Optional"
                        bind:value={createForm.email}
                        schema={emailSchema}
                        bind:invalid={createInvalid.email}
                    />
                    <TextInput
                        id="create-trainee-mobile"
                        label="Mobile Number"
                        placeholder="Optional"
                        bind:value={createForm.mobileNumber}
                    />
                    <div class="flex justify-end gap-2 pt-1">
                        <Button type="button" variant="ghost" onclick={() => (showCreateForm = false)}>Cancel</Button>
                        <Button
                            type="button"
                            disabled={creating || !createFormValid}
                            onclick={() => {
                                void handleCreate();
                            }}
                        >
                            {creating ? "Registering…" : "Register & Add"}
                        </Button>
                    </div>
                </div>
            {/if}
        </div>
    </div>
</div>
