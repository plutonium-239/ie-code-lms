<script lang="ts">
    import type { ProcessSchema } from "@lms/shared/spec/process.spec";
    import { untrack } from "svelte";
    import type { z } from "zod";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import FilePicker from "@/lib/components/FilePicker.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { assetUrl, MAX_UPLOAD_SIZE, uploadFile } from "@/utils";

    type Process = z.infer<typeof ProcessSchema>;

    type Props = { mode: "create" | "edit"; process?: Process; onClose: () => void; onSaved: () => Promise<void> };

    let { mode, process, onClose, onSaved }: Props = $props();

    // Form input fields
    let form = $state({ name: "", metaDescription: "", description: "", maxTrainees: "" });
    let formLobs = $state<string[]>([]);
    let formLobInput = $state("");

    // Per-field validity flags, synced from TextInput via bind:invalid
    let invalid = $state({ name: false, maxTrainees: false });

    // Image staging (File + object URL preview + saved S3 key fallback)
    let formProfileFile = $state<File | null>(null);
    let formBannerFile = $state<File | null>(null);
    let formProfilePreview = $state<string | null>(null);
    let formBannerPreview = $state<string | null>(null);
    let currentProfileKey = $state<string | null>(null);
    let currentBannerKey = $state<string | null>(null);

    // Cross-field error: duplicate LOB entry attempt (transient, cleared on next input)
    let lobError = $state<string | null>(null);
    // Per-image size-limit error (transient)
    let imageErrors = $state<{ profile: string | null; banner: string | null }>({ profile: null, banner: null });

    let submitting = $state(false);
    let phase = $state<"uploading" | "saving" | null>(null);

    // Per-field zod mini schemas
    const nameSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Process name is required."));
    const maxTraineesSchema = zMini
        .string()
        .check(zMini.refine(v => !v || (!isNaN(Number(v)) && Number(v) >= 1), "Must be at least 1."));

    // Cross-field: at least one LOB required
    const lobRequiredValid = $derived(formLobs.length > 0);

    // Submit gate
    const formValid = $derived(!invalid.name && !invalid.maxTrainees && lobRequiredValid);

    // Resolved preview URLs: staged file takes priority, else saved S3 key, else null
    const profilePreview = $derived(formProfilePreview ?? (currentProfileKey ? assetUrl(currentProfileKey) : null));
    const bannerPreview = $derived(formBannerPreview ?? (currentBannerKey ? assetUrl(currentBannerKey) : null));

    // Stage a picked profile/banner image: enforce the size limit, revoke the previous preview URL, then store the File and a fresh object URL for rendering
    function pickImage(kind: "profile" | "banner", file: File) {
        if (file.size > MAX_UPLOAD_SIZE) {
            imageErrors[kind] = "File exceeds the 200 MB size limit.";
            return;
        }
        imageErrors[kind] = null;
        clearImage(kind);
        const previewUrl = URL.createObjectURL(file);
        if (kind === "profile") {
            formProfileFile = file;
            formProfilePreview = previewUrl;
        } else {
            formBannerFile = file;
            formBannerPreview = previewUrl;
        }
    }

    // Release the staged image (and saved S3 fallback) for the given kind, revoking the object URL so the browser doesn't leak blob references
    function clearImage(kind: "profile" | "banner") {
        if (kind === "profile") {
            if (formProfilePreview) URL.revokeObjectURL(formProfilePreview);
            formProfileFile = null;
            formProfilePreview = null;
            currentProfileKey = null;
        } else {
            if (formBannerPreview) URL.revokeObjectURL(formBannerPreview);
            formBannerFile = null;
            formBannerPreview = null;
            currentBannerKey = null;
        }
    }

    // Upload any staged images to S3, then create or update the process record; surfaces API/network errors via toast and always re-enables the submit button in finally
    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!formValid) return;
        submitting = true;
        try {
            phase = "uploading";
            const profilePicture = formProfileFile
                ? await uploadFile(formProfileFile, "process-profile-picture", process?.id)
                : currentProfileKey;
            const bannerImage = formBannerFile
                ? await uploadFile(formBannerFile, "process-banner", process?.id)
                : currentBannerKey;
            phase = "saving";
            const json = {
                name: form.name.trim(),
                metaDescription: form.metaDescription.trim() || null,
                description: form.description.trim() || null,
                lineOfBusiness: formLobs,
                maxTrainees: form.maxTrainees ? Number(form.maxTrainees) : null,
                profilePicture,
                bannerImage,
            };
            if (mode === "create") {
                const res = await client.process.create.$post({ json });
                if (res.status === 201) {
                    toast.success({ description: "Process created successfully." });
                    onClose();
                    await onSaved();
                } else {
                    toast.error({
                        description: (res.data as { message?: string })?.message ?? "Failed to create process.",
                    });
                }
            } else {
                if (!process) return;
                const res = await client.process.update.$patch({ param: { process_id: process.id }, json });
                if (res.status === 200) {
                    toast.success({ description: "Process updated successfully." });
                    onClose();
                    await onSaved();
                } else if (res.status === 404) {
                    toast.error({ description: res.data.message ?? "Process not found." });
                } else {
                    toast.error({ description: "Failed to update process." });
                }
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            submitting = false;
            phase = null;
        }
    }

    // Initialise from the process prop (edit) or defaults (create) on mount — parent owns the {#if}.
    untrack(() => {
        if (mode === "edit" && process) {
            const p = process;
            form.name = p.name;
            form.metaDescription = p.metaDescription ?? "";
            form.description = p.description ?? "";
            form.maxTrainees = p.maxTrainees?.toString() ?? "";
            formLobs = [...(p.lineOfBusiness ?? [])];
            currentProfileKey = p.profilePicture;
            currentBannerKey = p.bannerImage;
        }
    });
</script>

{#snippet imageIcon()}
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="9" cy="9" r="2" />
        <path d="m21 15-3.5-3.5a1.5 1.5 0 0 0-2 0L6 21" />
    </svg>
{/snippet}

<div
    class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
    onclick={onClose}
    onkeydown={e => {
        if (e.key === "Escape") onClose();
    }}
    role="presentation"
>
    <div
        class="w-full max-w-lg max-h-[85vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
        onclick={e => e.stopPropagation()}
        onkeydown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby={mode === "create" ? "create-process-title" : "edit-process-title"}
        tabindex="-1"
    >
        <div class="flex items-center justify-between mb-6">
            <h3
                id={mode === "create" ? "create-process-title" : "edit-process-title"}
                class="font-display text-lg font-bold text-fg"
            >
                {mode === "create" ? "Create Process" : "Edit Process"}
            </h3>
            <button class="text-on-surface-variant hover:text-fg cursor-pointer" onclick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>

        <form class="space-y-4" onsubmit={handleSubmit}>
            <div>
                <TextInput
                    id="process-name"
                    label="Process Name"
                    placeholder="e.g. Onboarding Program 2026"
                    required
                    bind:value={form.name}
                    schema={nameSchema}
                    bind:invalid={invalid.name}
                />
            </div>

            <div>
                <TextInput
                    id="process-meta"
                    label="Meta Description"
                    placeholder="Short summary for listings"
                    bind:value={form.metaDescription}
                />
            </div>

            <div>
                <label for="process-description" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
                    Description
                </label>
                <textarea
                    id="process-description"
                    class="w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100 min-h-[80px] resize-y"
                    placeholder="Detailed description of the training program"
                    bind:value={form.description}
                ></textarea>
            </div>

            <div>
                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Lines of Business</span>
                <div class="flex gap-2 mb-2">
                    <TextInput id="process-lob" placeholder="Add a line of business" bind:value={formLobInput} />
                    <Button
                        type="button"
                        variant="secondary"
                        onclick={() => {
                            const trimmed = formLobInput.trim();
                            if (!trimmed) return;
                            if (formLobs.includes(trimmed)) {
                                lobError = "This line of business has already been added.";
                                return;
                            }
                            lobError = null;
                            formLobs.push(trimmed);
                            formLobInput = "";
                        }}>Add</Button
                    >
                </div>
                {#if lobError}
                    <p class="text-xs text-error mt-1.5 mb-2">{lobError}</p>
                {/if}
                {#if !lobRequiredValid}
                    <p class="text-xs text-error mt-1.5 mb-2">At least one line of business is required.</p>
                {/if}
                {#if formLobs.length > 0}
                    <div class="flex flex-wrap gap-2">
                        {#each formLobs as lob, i}
                            <span
                                class="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant"
                            >
                                {lob}
                                <button
                                    type="button"
                                    class="text-on-surface-variant hover:text-error cursor-pointer"
                                    onclick={() => formLobs.splice(i, 1)}
                                    aria-label="Remove {lob}"
                                >
                                    <svg
                                        width="12"
                                        height="12"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="2"
                                    >
                                        <path d="M18 6 6 18M6 6l12 12" />
                                    </svg>
                                </button>
                            </span>
                        {/each}
                    </div>
                {/if}
            </div>

            <div>
                <TextInput
                    id="process-max-trainees"
                    type="number"
                    label="Max Trainees"
                    placeholder="e.g. 50"
                    bind:value={form.maxTrainees}
                    schema={maxTraineesSchema}
                    bind:invalid={invalid.maxTrainees}
                />
            </div>

            <div>
                <FilePicker
                    label="Profile Picture"
                    text="Choose a profile picture"
                    accept="image/*"
                    file={formProfileFile}
                    previewUrl={profilePreview}
                    error={imageErrors.profile ?? undefined}
                    disabled={submitting}
                    icon={imageIcon}
                    onselect={f => pickImage("profile", f)}
                    onclear={() => clearImage("profile")}
                />
            </div>

            <div>
                <FilePicker
                    label="Banner Image"
                    text="Choose a banner image"
                    accept="image/*"
                    file={formBannerFile}
                    previewUrl={bannerPreview}
                    error={imageErrors.banner ?? undefined}
                    disabled={submitting}
                    icon={imageIcon}
                    onselect={f => pickImage("banner", f)}
                    onclear={() => clearImage("banner")}
                />
            </div>

            <!-- : Form actions: cancel + submit -->
            <div class="flex justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
                <Button type="submit" disabled={submitting || !formValid}>
                    {submitting
                        ? phase === "uploading"
                            ? "Uploading…"
                            : mode === "create"
                              ? "Creating…"
                              : "Saving…"
                        : mode === "create"
                          ? "Create Process"
                          : "Save Changes"}
                </Button>
            </div>
        </form>
    </div>
</div>
