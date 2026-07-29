<script lang="ts">
	import Button from "@/lib/components/Button.svelte";
	import FilePicker from "@/lib/components/FilePicker.svelte";
	import TextInput from "@/lib/components/TextInput.svelte";
	import TagCombobox from "@/lib/components/TagCombobox.svelte";
	import { client } from "@/api/api-client";
	import { MAX_UPLOAD_SIZE, uploadFile } from "@/utils";
	import { toast } from "@/lib/toast/toast.svelte";
	import { z as zMini } from "zod/mini";
	import { untrack } from "svelte";
	import type { ContentSchema } from "@lms/shared/spec/content.spec";
	import type { TagSchema } from "@lms/shared/spec/tag.spec";
	import type { z } from "zod";
	import { contentTypeValues, difficultyLevelValues } from "@lms/shared/enums";

	type Content = z.infer<typeof ContentSchema>;
	type Tag = z.infer<typeof TagSchema>;
	type ContentType = (typeof contentTypeValues)[number];
	type Difficulty = (typeof difficultyLevelValues)[number];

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
	});
	let formFile = $state<File | null>(null);
	let formTags = $state<Tag[]>([]);
	let finalizeTags = $state<(() => Promise<Tag[]>) | undefined>();

	// Per-field validity flags, synced from TextInput via bind:invalid
	let invalid = $state({ title: false, duration: false, url: false });

	// Cross-field / transient errors not owned by a single TextInput
	let typeError = $state<string | null>(null);
	let difficultyError = $state<string | null>(null);
	let fileError = $state<string | null>(null);

	let submitting = $state(false);
	let phase = $state<"uploading" | "saving" | null>(null);

	// Per-field zod mini schemas
	const titleSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Title is required."));
	const durationSchema = zMini.string().check(
		zMini.refine(v => !v || (!isNaN(Number(v)) && Number(v) >= 1), "Duration must be a positive number."),
	);
	// URL schema only applies when type === "Embedded Link"; allow empty (handled by cross-field check)
	const urlSchema = zMini.string().check(
		zMini.refine(v => !v || zMini.url().safeParse(v).success, "Enter a valid URL."),
	);

	// Cross-field validity
	const typeValid = $derived(form.type !== "");
	const difficultyValid = $derived(form.difficulty !== "");
	// Embedded Link requires a URL; other types require a file in create mode (edit keeps the existing s3Key)
	const fileOrUrlValid = $derived(
		form.type === "Embedded Link" ? form.url.trim() !== "" : mode === "edit" || formFile !== null,
	);

	const formValid = $derived(
		!invalid.title && !invalid.duration && !invalid.url && typeValid && difficultyValid && fileOrUrlValid,
	);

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

	// Finalize uncommitted tags, enforce file size limit, upload to S3, then create or update the content record
	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (!formValid) return;
		submitting = true;
		try {
			// Finalize any uncommitted tags before saving.
			if (finalizeTags) formTags = await finalizeTags();

			if (mode === "create") {
				const available = await checkTitleAvailability();
				if (!available) {
					invalid.title = true;
					submitting = false;
					return;
				}
			}

			let s3Key: string | null = null;
			if (formFile) {
				if (formFile.size > MAX_UPLOAD_SIZE) {
					fileError = "File exceeds the 200 MB size limit.";
					submitting = false;
					return;
				}
				phase = "uploading";
				s3Key = await uploadFile(formFile, "course-content", processId);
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
				const res = await client.content.update.$patch({
					param: { content_id: content.id },
					json: updateJson,
				});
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
			formTags = c.tags ? [...c.tags] : [];
		}
	});
</script>

<div
	class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
	onclick={onClose}
	onkeydown={e => { if (e.key === "Escape") onClose() }}
	role="presentation"
>
	<div
		class="w-full max-w-lg max-h-[85vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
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
				class="font-display text-lg font-bold text-fg"
			>
				{mode === "create" ? "Create Content" : "Edit Content"}
			</h3>
			<button
				class="text-on-surface-variant hover:text-fg cursor-pointer"
				onclick={onClose}
				aria-label="Close"
			>
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M18 6 6 18M6 6l12 12" />
				</svg>
			</button>
		</div>

		<form class="space-y-4" onsubmit={handleSubmit}>
			<div>
				<TextInput
					id="content-title"
					label="Title"
					placeholder="e.g. Safety Training Module 1"
					required
					bind:value={form.title}
					schema={titleSchema}
					bind:invalid={invalid.title} />
			</div>

			<div>
				<span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Content Type</span>
				<select
					id="content-type"
					class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 focus:outline-2 focus:outline-primary"
					bind:value={form.type}
					disabled={mode === "edit"}
				>
					<option value="" disabled>Select a type</option>
					{#each contentTypeValues as t}
						<option value={t}>{t}</option>
					{/each}
				</select>
				{#if !typeValid}
					<p class="text-xs text-error mt-1.5">Content type is required.</p>
				{/if}
				{#if mode === "edit"}
					<p class="text-xs text-on-surface-variant mt-1.5">Content type cannot be changed after creation.</p>
				{/if}
			</div>

			<div>
				<span class="block text-sm font-semibold text-on-surface-variant mb-1.5">Difficulty</span>
				<select
					id="content-difficulty"
					class="w-full h-10 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 focus:outline-2 focus:outline-primary"
					bind:value={form.difficulty}
				>
					<option value="" disabled>Select a difficulty</option>
					{#each difficultyLevelValues as d}
						<option value={d}>{d}</option>
					{/each}
				</select>
				{#if !difficultyValid}
					<p class="text-xs text-error mt-1.5">Difficulty is required.</p>
				{/if}
			</div>

			<div>
				<label for="content-description" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
					Description
				</label>
				<textarea
					id="content-description"
					class="w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100 min-h-[80px] resize-y"
					placeholder="Short description of the training material"
					bind:value={form.description}></textarea>
			</div>

			<div>
				<TextInput
					id="content-duration"
					type="number"
					label="Duration (minutes)"
					placeholder="e.g. 30"
					bind:value={form.duration}
					schema={durationSchema}
					bind:invalid={invalid.duration} />
			</div>

			<div>
				<TagCombobox
					{processId}
					selected={formTags}
					label="Tags"
					placeholder="Search and select tags…"
					disabled={submitting}
					bind:finalizeTags
					onchange={tags => { formTags = tags; }} />
			</div>

			{#if form.type === "Embedded Link"}
				<div>
					<TextInput
						id="content-url"
						label="Embed URL"
						placeholder="https://…"
						bind:value={form.url}
						schema={urlSchema}
						bind:invalid={invalid.url} />
					{#if !invalid.url && !form.url.trim()}
						<p class="text-xs text-error mt-1.5">An embed URL is required for Embedded Link content.</p>
					{/if}
				</div>
			{:else if form.type}
				<div>
					<FilePicker
						label="File"
						text={form.type ? "Choose a file to upload" : "Select a content type first"}
						accept={form.type === "Video" ? "video/*" : form.type === "Image" ? "image/*" : "*/*"}
						file={formFile}
						error={fileError ?? undefined}
						disabled={submitting}
						onselect={f => {
							formFile = f;
							fileError = null;
						}}
						onclear={() => { formFile = null; }} />
					{#if mode === "create" && !formFile}
						<p class="text-xs text-error mt-1.5">A file is required for this content type.</p>
					{/if}
					<p class="text-xs text-on-surface-variant mt-1.5">
						Accepted formats: {form.type}. Max 200 MB.
					</p>
				</div>
			{/if}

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
		</form>
	</div>
</div>
