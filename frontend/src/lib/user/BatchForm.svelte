<script lang="ts">
    import { CalendarPlus } from "@lucide/svelte";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    type Props = { processId: string; onClose: () => void; onSaved: () => Promise<void> };

    let { processId, onClose, onSaved }: Props = $props();

    // Form input fields
    let form = $state({ name: "", startDate: "" });
    let invalid = $state({ name: false });
    let submitting = $state(false);

    const nameSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Batch name is required."));

    const formValid = $derived(!invalid.name && form.name.trim() !== "");

    // Create the batch; empty startDate is sent as null per the spec's optional/nullable contract
    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!formValid) return;
        submitting = true;
        try {
            const res = await client.process.batch.create.$post({
                param: { process_id: processId },
                json: {
                    name: form.name.trim(),
                    startDate: form.startDate ? new Date(form.startDate).toISOString().slice(0, 10) : null,
                },
            });
            if (res.status === 201) {
                toast.success({ description: `Batch “${form.name.trim()}” created.` });
                onClose();
                await onSaved();
            } else {
                toast.error({ description: (res.data as { message?: string })?.message ?? "Failed to create batch." });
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
        aria-labelledby="create-batch-title"
        tabindex="-1"
    >
        <div class="flex items-center justify-between mb-6">
            <h3 id="create-batch-title" class="font-display text-lg font-bold text-fg">Create Batch</h3>
            <button class="text-on-surface-variant hover:text-fg cursor-pointer" onclick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>

        <form class="space-y-4" onsubmit={handleSubmit}>
            <div>
                <TextInput
                    id="batch-name"
                    label="Batch Name"
                    required
                    bind:value={form.name}
                    schema={nameSchema}
                    bind:invalid={invalid.name}
                />
            </div>

            <div>
                <label for="batch-start-date" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    Start Date
                </label>
                <input
                    id="batch-start-date"
                    type="date"
                    class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100"
                    bind:value={form.startDate}
                />
            </div>

            <!-- : Form actions: cancel + submit -->
            <div class="flex justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
                <Button type="submit" disabled={submitting || !formValid}>
                    <CalendarPlus size={16} />
                    {submitting ? "Creating…" : "Create Batch"}
                </Button>
            </div>
        </form>
    </div>
</div>
