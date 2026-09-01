<script lang="ts">
    import { userPermissionValues } from "@lms/shared/enums";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import SegmentedControl from "@/lib/components/SegmentedControl.svelte";
    import SegmentedControlOption from "@/lib/components/SegmentedControlOption.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    type AssignableRole = "Admin" | "Trainer";
    type Permission = (typeof userPermissionValues)[number];
    type Availability = "idle" | "checking" | "available" | "taken";

    type Props = { processId: string; onClose: () => void; onSaved: () => Promise<void> };

    let { processId, onClose, onSaved }: Props = $props();

    // Form input fields
    let form = $state({ name: "", email: "", empId: "", mobileNumber: "" });
    let role = $state<AssignableRole>("Trainer");
    let permissions = $state<Permission[]>([]);

    // Per-field validity flags, synced from TextInput via bind:invalid
    let invalid = $state({ name: false, email: false, empId: false });

    // Async availability state for email + employee ID, checked against existing accounts
    let emailStatus = $state<Availability>("idle");
    let empIdStatus = $state<Availability>("idle");

    let submitting = $state(false);

    // Per-field zod mini schemas
    const nameSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Full name is required."));
    const emailSchema = zMini
        .string()
        .check(zMini.refine(v => !v || zMini.email().safeParse(v).success, "Enter a valid email address."));
    const empIdSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Employee ID is required."));

    // Submit gate
    const formValid = $derived(
        !invalid.name &&
            !invalid.email &&
            !invalid.empId &&
            form.name.trim() !== "" &&
            form.empId.trim() !== "" &&
            empIdStatus === "available" &&
            (form.email.trim() === "" || emailStatus === "available"),
    );

    let emailTimer: ReturnType<typeof setTimeout> | undefined;
    let empIdTimer: ReturnType<typeof setTimeout> | undefined;

    // Debounced availability lookups; reset to idle when the field is empty/invalid so stale results never gate the form
    function handleEmailInput(v: string) {
        clearTimeout(emailTimer);
        const email = v.trim();
        if (!email || !zMini.email().safeParse(email).success) {
            emailStatus = "idle";
            return;
        }
        emailStatus = "checking";
        emailTimer = setTimeout(async () => {
            try {
                const res = await client.user.email.$get({ query: { email } });
                emailStatus = res.status === 200 && res.data.available ? "available" : "taken";
            } catch {
                emailStatus = "idle";
            }
        }, 400);
    }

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

    // "All" implies every other permission, so selecting it replaces the set
    function togglePermission(p: Permission) {
        if (p === "All") {
            permissions = permissions.includes("All") ? [] : ["All"];
            return;
        }
        const withoutAll = permissions.filter(x => x !== "All");
        permissions = withoutAll.includes(p) ? withoutAll.filter(x => x !== p) : [...withoutAll, p];
    }

    // Register the account, then enroll the new user into this Process with the chosen role
    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!formValid) return;
        submitting = true;
        try {
            const registerRes = await client.auth.register.$post({
                json: {
                    name: form.name.trim(),
                    empId: form.empId.trim(),
                    email: form.email.trim() || null,
                    mobileNumber: form.mobileNumber.trim() || undefined,
                    permissions: permissions.length > 0 ? permissions : undefined,
                },
            });
            if (registerRes.status === 409) {
                toast.error({ description: registerRes.data.message });
                return;
            }
            if (registerRes.status !== 201) {
                toast.error({ description: "Failed to create the user." });
                return;
            }
            const enrollRes = await client.process.enroll.$post({
                param: { process_id: processId },
                json: { enrollments: [{ userId: registerRes.data.id, role }] },
            });
            if (enrollRes.status === 201) {
                toast.success({
                    description: `${form.name.trim()} added as ${role}. Temporary password: ${form.empId.trim().toUpperCase()}@IE`,
                });
                onClose();
                await onSaved();
            } else {
                toast.error({ description: "User created, but could not be added to this Process." });
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            submitting = false;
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
        aria-labelledby="add-user-title"
        tabindex="-1"
    >
        <div class="flex items-center justify-between mb-6">
            <h3 id="add-user-title" class="font-display text-lg font-bold text-fg">Add User</h3>
            <button class="text-on-surface-variant hover:text-fg cursor-pointer" onclick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>

        <form class="space-y-4" onsubmit={handleSubmit}>
            <div>
                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    Role<span class="text-error ml-0.5">*</span>
                </span>
                <SegmentedControl bind:value={role} ariaLabel="User role">
                    <SegmentedControlOption value="Trainer" label="Trainer" />
                    <SegmentedControlOption value="Admin" label="Admin" />
                </SegmentedControl>
                <p class="text-xs text-on-surface-variant mt-1.5">Trainees are added through batches, not here.</p>
            </div>

            <div>
                <TextInput
                    id="add-user-name"
                    label="Full Name"
                    required
                    bind:value={form.name}
                    schema={nameSchema}
                    bind:invalid={invalid.name}
                />
            </div>

            <div>
                <TextInput
                    id="add-user-empid"
                    label="Employee ID"
                    required
                    uppercase
                    bind:value={form.empId}
                    schema={empIdSchema}
                    bind:invalid={invalid.empId}
                    oninput={handleEmpIdInput}
                />
                {#if empIdStatus === "checking"}
                    <p class="text-xs text-on-surface-variant mt-1.5">Checking availability…</p>
                {:else if empIdStatus === "available"}
                    <p class="text-xs text-success mt-1.5">Employee ID is available.</p>
                {:else if empIdStatus === "taken"}
                    <p class="text-xs text-error mt-1.5">This Employee ID is already registered.</p>
                {/if}
            </div>

            <div>
                <TextInput
                    id="add-user-email"
                    type="email"
                    label="Email"
                    placeholder="Optional — a registration email is sent if provided"
                    bind:value={form.email}
                    schema={emailSchema}
                    bind:invalid={invalid.email}
                    oninput={handleEmailInput}
                />
                {#if emailStatus === "checking"}
                    <p class="text-xs text-on-surface-variant mt-1.5">Checking availability…</p>
                {:else if emailStatus === "available"}
                    <p class="text-xs text-success mt-1.5">Email is available.</p>
                {:else if emailStatus === "taken"}
                    <p class="text-xs text-error mt-1.5">This email is already registered.</p>
                {/if}
            </div>

            <div>
                <TextInput
                    id="add-user-mobile"
                    label="Mobile Number"
                    placeholder="Optional"
                    bind:value={form.mobileNumber}
                />
            </div>

            <div>
                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Permissions</span>
                <div
                    class="inline-flex rounded-lg overflow-clip divide-x divide-bg bg-surface-variant"
                    role="group"
                    aria-label="Permissions"
                >
                    {#each userPermissionValues as p (p)}
                        <button
                            type="button"
                            class="h-10 px-4 text-sm font-semibold leading-none font-body cursor-pointer transition-[background-color,color] duration-100 {permissions.includes(
                                p,
                            )
                                ? 'bg-primary text-on-primary'
                                : 'bg-transparent text-on-surface hover:bg-surface-container-high'}"
                            aria-pressed={permissions.includes(p)}
                            onclick={() => togglePermission(p)}
                        >
                            {p}
                        </button>
                    {/each}
                </div>
            </div>

            <!-- : Form actions: cancel + submit -->
            <div class="flex justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
                <Button type="submit" disabled={submitting || !formValid}>
                    {submitting ? "Adding…" : "Add User"}
                </Button>
            </div>
        </form>
    </div>
</div>
