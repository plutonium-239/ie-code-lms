<script lang="ts">
    import { contentTypeValues, difficultyLevelValues } from "@lms/shared/enums";
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { TagSchema } from "@lms/shared/spec/tag.spec";
    import { Lock, Timer } from "@lucide/svelte";
    import { useDebounce } from "runed";
    import { untrack } from "svelte";
    import type { z } from "zod";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import FilePicker from "@/lib/components/FilePicker.svelte";
    import TagCombobox from "@/lib/components/TagCombobox.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { MAX_UPLOAD_SIZE, uploadFile } from "@/utils";

    import SegmentedControl from "../components/SegmentedControl.svelte";
    import SegmentedControlOption from "../components/SegmentedControlOption.svelte";

    type Content = z.infer<typeof ContentSchema>;
    type Tag = z.infer<typeof TagSchema>;
    type ContentType = Content["type"];
    type Difficulty = Content["difficultyLevel"];

    // Display string + FilePicker accept filter per content type. `accept` takes MIME types or dot-prefixed
    // extensions; extensions are authoritative since S3 keeps the original file extension in the s3Key.
    const typeFileFormats: Record<ContentType, { formats: string[]; accept: string }> = {
        Video: { formats: ["MP4", "WebM", "MOV"], accept: "video/*" },
        Presentation: { formats: ["PPT", "PPTX"], accept: ".ppt,.pptx" },
        PDF: { formats: ["PDF"], accept: "application/pdf,.pdf" },
        Document: { formats: ["DOC", "DOCX", "TXT", "MD"], accept: ".doc,.docx,.txt,.md,.markdown" },
        Spreadsheet: { formats: ["XLS", "XLSX", "CSV"], accept: ".xls,.xlsx,.csv" },
        Image: { formats: ["PNG", "JPG", "GIF", "WebP"], accept: "image/*" },
        "Embedded Link": { formats: [], accept: "" },
    };

    type Props = {
        mode: "create" | "edit";
        content?: Content;
        processId: string;
        onClose: () => void;
        onSaved: () => Promise<void>;
    };

    let { mode, content, processId, onClose, onSaved }: Props = $props();

    // Form input fields. `finalizeTags` is a bindable callback from TagCombobox used to flush uncommitted tags before save.
    let form = $state({
        title: "",
        type: "" as ContentType | "",
        difficulty: "" as Difficulty | "",
        description: "",
        duration: "",
        url: "",
        tags: [] as Tag[],
        file: null as File | null,
    });
    let finalizeTags = $state<(() => Promise<Tag[]>) | undefined>();

    // Per-field validity flags, synced from TextInput via bind:invalid
    let invalid = $state({ title: false, duration: false, url: false });

    // Cross-field / transient errors not owned by a single TextInput
    let fileError = $state<string | undefined>(undefined);

    let submitting = $state(false);
    let phase = $state<"uploading" | "saving" | null>(null);

    // Per-field zod mini schemas
    const titleSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Title is required."));
    const durationSchema = zMini
        .string()
        .check(zMini.refine(v => !v || (!isNaN(Number(v)) && Number(v) >= 1), "Duration must be a positive number."));
    // URL schema only applies when type === "Embedded Link"; allow empty (handled by cross-field check)
    const urlSchema = zMini
        .string()
        .check(zMini.refine(v => !v || zMini.url().safeParse(v).success, "Enter a valid URL."));

    // Cross-field validity
    const typeValid = $derived(form.type !== "");
    const difficultyValid = $derived(form.difficulty !== "");
    // Embedded Link requires a URL; other types require a file in create mode (edit keeps the existing s3Key)
    const fileOrUrlValid = $derived(
        form.type === "Embedded Link" ? form.url !== "" && !invalid.url : !!form.file && !fileError,
    );

    const formValid = $derived(!invalid.title && !invalid.duration && typeValid && difficultyValid && fileOrUrlValid);

    // Step 1 (type + source) gates Step 2 — file/URL must be provided before metadata entry
    const step1Valid = $derived(typeValid && fileOrUrlValid);

    // Check the title against the API for uniqueness within this process (create mode only); treats API failure as "available" to avoid blocking the user
    async function checkTitleAvailability(): Promise<boolean> {
        if (!form.title.trim()) return true;
        const res = await client.content.checkTitle.$get({
            param: { process_id: processId },
            query: { title: form.title.trim() },
        });
        if (res.status === 200) {
            return res.data.available;
        }
        return true;
    }

    const debouncedCheckTitle = useDebounce(async () => {
        const title = form.title.trim();
        const available = await checkTitleAvailability();
        // Discard the result if the user kept typing while the request was in flight
        if (form.title.trim() === title) {
            titleAvailability = available;
            invalid.title = !available;
        }
    }, 400);

    let titleAvailability = $state<boolean | undefined>(undefined);

    $effect(() => {
        if (mode !== "create") return;
        const title = form.title;
        if (!title.trim()) {
            debouncedCheckTitle.cancel();
            titleAvailability = undefined;
            return;
        }
        untrack(() => debouncedCheckTitle().catch(() => {}));
    });
    // Finalize uncommitted tags, enforce file size limit, upload to S3, then create or update the content record
    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!formValid) return;
        submitting = true;
        try {
            // Finalize any uncommitted tags before saving.
            if (finalizeTags) form.tags = await finalizeTags();

            if (mode === "create") {
                const available = await checkTitleAvailability();
                if (!available) {
                    invalid.title = true;
                    submitting = false;
                    return;
                }
            }

            let s3Key: string | null = null;
            if (form.file) {
                if (form.file.size > MAX_UPLOAD_SIZE) {
                    fileError = "File exceeds the 200 MB size limit.";
                    submitting = false;
                    return;
                }
                phase = "uploading";
                s3Key = await uploadFile(form.file, "course-content", processId);
            }

            phase = "saving";
            const baseJson = {
                title: form.title.trim(),
                type: form.type as ContentType,
                difficultyLevel: form.difficulty as Difficulty,
                processId,
                description: form.description.trim() || null,
                duration: form.duration ? Number(form.duration) : null,
            };
            const json =
                form.type === "Embedded Link"
                    ? { ...baseJson, url: form.url.trim() }
                    : s3Key
                      ? { ...baseJson, s3Key }
                      : baseJson;

            if (mode === "create") {
                const res = await client.content.create.$post({ json });
                if (res.status === 201) {
                    toast.success({ description: "Content created." });
                    onClose();
                    await onSaved();
                } else {
                    toast.error({ description: "Failed to create content." });
                }
            } else {
                if (!content) return;
                const updateJson = {
                    title: form.title.trim(),
                    difficultyLevel: form.difficulty as Difficulty,
                    description: form.description.trim() || null,
                    ...(form.duration ? { duration: Number(form.duration) } : {}),
                };
                const res = await client.content.update.$patch({ param: { content_id: content.id }, json: updateJson });
                if (res.status === 200) {
                    toast.success({ description: "Content updated." });
                    onClose();
                    await onSaved();
                } else {
                    toast.error({ description: "Failed to update content." });
                }
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            submitting = false;
            phase = null;
        }
    }

    // Initialise from the content prop (edit) or defaults (create) on mount — parent owns the {#if}.
    untrack(() => {
        if (mode === "edit" && content) {
            const c = content;
            form.title = c.title;
            form.type = c.type;
            form.difficulty = c.difficultyLevel;
            form.description = c.description ?? "";
            form.duration = c.duration?.toString() ?? "";
            form.url = c.url ?? "";
            form.tags = c.tags ? [...c.tags] : [];
        }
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
        class="w-max max-h-[85vh] overflow-auto bg-surface-container border border-outline-variant rounded-md p-6"
        onclick={e => e.stopPropagation()}
        onkeydown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby={mode === "create" ? "create-content-title" : "edit-content-title"}
        tabindex="-1"
    >
        <div class="flex items-center justify-between mb-6">
            <h3
                id={mode === "create" ? "create-content-title" : "edit-content-title"}
                class="font-display text-lg font-bold text-primary"
            >
                {mode === "create" ? "Create Content" : "Edit Content"}
            </h3>
            <button class="text-on-surface-variant hover:text-fg cursor-pointer" onclick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>

        <form onsubmit={handleSubmit}>
            <!-- : Two-step stepper: numbered circles on the left joined by a vertical connector line -->
            <div class="flex flex-col">
                <!-- Step 1: content type + source -->
                <div class="flex gap-4">
                    <div class="flex flex-col items-center">
                        <div
                            class="w-8 h-8 rounded-full border-2 flex items-center justify-center text-sm font-semibold shrink-0 transition-colors {step1Valid
                                ? 'border-primary bg-primary text-on-primary'
                                : 'border-outline text-on-surface-variant bg-transparent'}"
                        >
                            {#if step1Valid}
                                <svg
                                    width="14"
                                    height="14"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="3"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                >
                                    <path d="M20 6 9 17l-5-5" />
                                </svg>
                            {:else}
                                1
                            {/if}
                        </div>
                        <div class="w-px flex-1 bg-outline-variant my-2"></div>
                    </div>

                    <div class="flex-1 pb-6">
                        <h4 class="font-display font-semibold text-fg text-base">Content Source</h4>
                        <p class="text-xs text-on-surface-variant mb-3">
                            Choose the type and provide the file or link.
                        </p>

                        <div class="space-y-4">
                            <div>
                                <span class="block text-sm font-semibold text-on-surface-variant mb-1.5"
                                    >Content Type</span
                                >
                                <SegmentedControl
                                    bind:value={form.type}
                                    ariaLabel="Select Content Type"
                                    disabled={mode === "edit"}
                                >
                                    {#each contentTypeValues as t}
                                        <SegmentedControlOption value={t} label={t} />
                                    {/each}
                                </SegmentedControl>
                                {#if !typeValid}
                                    <p class="text-xs text-error mt-1.5">Content type is required.</p>
                                {/if}
                                {#if mode === "edit"}
                                    <p class="text-xs text-on-surface-variant mt-1.5">
                                        Content type cannot be changed after creation.
                                    </p>
                                {/if}
                            </div>

                            {#if form.type === "Embedded Link"}
                                <div>
                                    <TextInput
                                        id="content-url"
                                        label="Embed URL"
                                        placeholder="https://…"
                                        bind:value={form.url}
                                        schema={urlSchema}
                                        bind:invalid={invalid.url}
                                    />
                                    {#if !invalid.url && !form.url.trim()}
                                        <p class="text-xs text-error mt-1.5">
                                            An embed URL is required for Embedded Link content.
                                        </p>
                                    {/if}
                                </div>
                            {:else if form.type}
                                <div>
                                    <FilePicker
                                        label="File"
                                        text={form.type ? "Choose a file to upload" : "Select a content type first"}
                                        accept={typeFileFormats[form.type].accept}
                                        file={form.file}
                                        error={fileError}
                                        disabled={submitting}
                                        onselect={f => {
                                            form.file = f;
                                            fileError = undefined;
                                        }}
                                        onclear={() => {
                                            form.file = null;
                                        }}
                                    />
                                    {#if mode === "create" && !form.file}
                                        <p class="text-xs text-error mt-1.5">
                                            A file is required for this content type.
                                        </p>
                                    {/if}
                                    <p class="text-xs text-on-surface-variant mt-1.5">
                                        Accepted formats:
                                        <span class="inline-flex gap-1">
                                            {#each typeFileFormats[form.type].formats as fmt}
                                                <span
                                                    class="bg-secondary-container px-1 py-0.5 text-on-secondary-container rounded-sm font-mono"
                                                    >{fmt}</span
                                                >
                                            {/each}
                                        </span>
                                        . Max 200 MB.
                                    </p>
                                </div>
                            {/if}
                        </div>
                    </div>
                </div>

                <!-- Step 2: title, difficulty, description, duration, tags -->
                <div class="flex gap-4">
                    <div class="flex flex-col items-center">
                        <div
                            class="w-8 h-8 rounded-full border-2 flex items-center justify-center text-sm font-semibold shrink-0 transition-colors {step1Valid
                                ? 'border-primary bg-primary text-on-primary'
                                : 'border-outline text-on-surface-variant bg-transparent'}"
                        >
                            2
                        </div>
                    </div>

                    <div class="flex-1">
                        <h4 class="font-display font-semibold text-fg text-base">Details</h4>
                        <p class="text-xs text-on-surface-variant mb-3">
                            Add a title, difficulty, and supporting info.
                        </p>

                        <!-- : relative wrapper so the overlay covers only the fields, leaving the action buttons clickable -->
                        <div class="relative">
                            <div class="space-y-4">
                                <div>
                                    <TextInput
                                        id="content-title"
                                        label="Title"
                                        placeholder="e.g. Safety Training Module 1"
                                        required
                                        bind:value={form.title}
                                        schema={titleSchema}
                                        bind:invalid={invalid.title}
                                    />
                                    {#if mode === "create" && titleAvailability === false}
                                        <p class="text-xs text-error mt-1.5">
                                            A content with this title already exists in this process.
                                        </p>
                                    {/if}
                                </div>

                                <div class="grid grid-cols-2">
                                    <div>
                                        <span class="block text-sm font-semibold text-on-surface-variant mb-1.5"
                                            >Difficulty<span class="text-error ml-0.5">*</span></span
                                        >
                                        <SegmentedControl
                                            bind:value={form.difficulty}
                                            ariaLabel="Select Content Difficulty"
                                        >
                                            {#each difficultyLevelValues as d}
                                                <SegmentedControlOption value={d} label={d} />
                                            {/each}
                                        </SegmentedControl>
                                        {#if !difficultyValid}
                                            <p class="text-xs text-error mt-1.5">Difficulty is required.</p>
                                        {/if}
                                    </div>

                                    <div>
                                        <TextInput
                                            preIcon={Timer}
                                            id="content-duration"
                                            type="number"
                                            label="Duration (minutes)"
                                            placeholder="e.g. 30"
                                            bind:value={form.duration}
                                            schema={durationSchema}
                                            bind:invalid={invalid.duration}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label
                                        for="content-description"
                                        class="block text-sm font-semibold text-on-surface-variant mb-1.5"
                                    >
                                        Description
                                    </label>
                                    <textarea
                                        id="content-description"
                                        class="w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100 min-h-20 resize-y"
                                        placeholder="Short description of the training material"
                                        bind:value={form.description}
                                    ></textarea>
                                </div>

                                <div>
                                    <TagCombobox
                                        {processId}
                                        bind:selected={form.tags}
                                        label="Tags"
                                        placeholder="Search and select tags…"
                                        disabled={submitting}
                                        bind:finalizeTags
                                        allowCreation={true}
                                    />
                                </div>
                            </div>

                            {#if !step1Valid}
                                <!-- : Overlay blocks interaction with step 2 until step 1 is completed; content stays visible underneath -->
                                <div
                                    class="absolute inset-0 bg-surface-container/80 text-on-surface-variant backdrop-blur-[2px] rounded-md flex flex-col items-center justify-center gap-1.5 text-center px-4"
                                >
                                    <!-- 								<Lock size={18} />
								<span class="text-sm font-medium">
									Complete step 1 to continue
								</span> -->
                                </div>
                            {/if}
                        </div>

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
                                      ? "Create Content"
                                      : "Save Changes"}
                            </Button>
                        </div>
                    </div>
                </div>
            </div>
        </form>
    </div>
</div>
