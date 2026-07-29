<script lang="ts">
	import Button from "@/lib/components/Button.svelte";
	import TextInput from "@/lib/components/TextInput.svelte";
	import { client } from "@/api/api-client";
	import { toast } from "@/lib/toast/toast.svelte";
	import { z as zMini } from "zod/mini";
	import { untrack } from "svelte";
	import type { ContentSchema } from "@lms/shared/spec/content.spec";
	import type { TagSchema } from "@lms/shared/spec/tag.spec";
	import type { z } from "zod";

	type Content = z.infer<typeof ContentSchema>;
	type Tag = z.infer<typeof TagSchema>;

	type Props = {
		processId: string;
		onClose: () => void;
		onSaved: () => Promise<void>;
	};

	let { processId, onClose, onSaved }: Props = $props();

	// Form input fields. `tags` and `content` hold the available options loaded from the API to scope the AI generation.
	let form = $state({
		title: "",
		numEasy: "0",
		numMedium: "0",
		numHard: "0",
	});
	let formTags = $state<string[]>([]);
	let formContentIds = $state<string[]>([]);

	// Per-field validity flags, synced from TextInput via bind:invalid
	let invalid = $state({ numEasy: false, numMedium: false, numHard: false });

	let submitting = $state(false);
	let tags = $state<Tag[]>([]);
	let content = $state<Content[]>([]);
	let loadingOptions = $state(false);

	// Per-field zod mini schemas (non-negative integers; empty allowed since defaults to 0)
	const countSchema = zMini.string().check(
		zMini.refine(v => !v || (!isNaN(Number(v)) && Number(v) >= 0), "Enter 0 or more."),
	);

	// Cross-field: at least one question requested
	const compositionValid = $derived(Number(form.numEasy || 0) + Number(form.numMedium || 0) + Number(form.numHard || 0) > 0);

	// Submit gate
	const formValid = $derived(!invalid.numEasy && !invalid.numMedium && !invalid.numHard && compositionValid);

	// Sum of requested easy + medium + hard question counts, shown as a live counter
	const totalRequested = $derived(Number(form.numEasy || 0) + Number(form.numMedium || 0) + Number(form.numHard || 0));

	// Load tags and published content for this process in parallel to populate the scoping selectors; failure is non-critical (selectors just stay empty)
	async function fetchOptions() {
		loadingOptions = true;
		try {
			const [tagsRes, contentRes] = await Promise.all([
				client.tag.process.$get({ param: { process_id: processId }, query: {} }),
				client.content.process.$get({ param: { process_id: processId }, query: {} }),
			]);
			if (tagsRes.status === 200) tags = tagsRes.data as Tag[];
			if (contentRes.status === 200) {
				content = (contentRes.data as Content[]).filter(c => c.status === "Published");
			}
		} catch {
			// Non-critical — fields just stay empty.
		} finally {
			loadingOptions = false;
		}
	}

	// Submit the AI generation request to the generated-session API; on success closes the modal and triggers the parent's onSaved callback
	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (!formValid) return;
		submitting = true;
		try {
			const res = await client.generatedSession.create.$post({
				param: { process_id: processId },
				json: {
					title: form.title.trim() || null,
					numEasy: Number(form.numEasy),
					numMedium: Number(form.numMedium),
					numHard: Number(form.numHard),
					tags: formTags.length ? formTags : undefined,
					contentIds: formContentIds.length ? formContentIds : undefined,
				},
			});
			if (res.status === 201) {
				toast.success({ description: "AI questions generated." });
				onClose();
				await onSaved();
			} else {
				toast.error({ description: (res.data as { message?: string })?.message ?? "Failed to generate questions." });
			}
		} catch (err) {
			toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
		} finally {
			submitting = false;
		}
	}

	// On mount: load scoping options. Parent owns the {#if} so initial form state is just the defaults above.
	untrack(() => { void fetchOptions(); });
</script>

<div
	class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
	onclick={onClose}
	onkeydown={e => { if (e.key === "Escape") onClose() }}
	role="presentation"
>
	<div
		class="w-full max-w-xl max-h-[88vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md p-6"
		onclick={e => e.stopPropagation()}
		onkeydown={() => {}}
		role="dialog"
		aria-modal="true"
		aria-labelledby="ai-generate-title"
		tabindex="-1"
	>
		<div class="flex items-center justify-between mb-6">
			<h3 id="ai-generate-title" class="font-display text-lg font-bold text-fg">
				Generate Questions with AI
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
					id="ai-title"
					label="Session Title"
					placeholder="e.g. Onboarding Recap"
					bind:value={form.title} />
			</div>

			<div>
				<span class="block text-sm font-semibold text-on-surface-variant mb-2">How many to generate?</span>
				<div class="grid grid-cols-3 gap-3">
					<div>
						<TextInput
							id="ai-easy"
							type="number"
							label="Easy"
							bind:value={form.numEasy}
							schema={countSchema}
							bind:invalid={invalid.numEasy} />
					</div>
					<div>
						<TextInput
							id="ai-medium"
							type="number"
							label="Medium"
							bind:value={form.numMedium}
							schema={countSchema}
							bind:invalid={invalid.numMedium} />
					</div>
					<div>
						<TextInput
							id="ai-hard"
							type="number"
							label="Hard"
							bind:value={form.numHard}
							schema={countSchema}
							bind:invalid={invalid.numHard} />
					</div>
				</div>
				{#if !compositionValid}
					<p class="text-xs text-error mt-1.5">Generate at least one question.</p>
				{/if}
				<p class="text-xs text-on-surface-variant mt-2">
					{totalRequested} question{totalRequested === 1 ? "" : "s"} will be created as drafts.
				</p>
			</div>

			<div>
				<span class="block text-sm font-semibold text-on-surface-variant mb-2">Topics (optional)</span>
				{#if loadingOptions}
					<div class="h-8 bg-surface-container-high rounded animate-pulse"></div>
				{:else if tags.length === 0}
					<p class="text-xs text-on-surface-variant">No topics in this process yet.</p>
				{:else}
					<div class="flex flex-wrap gap-2">
						{#each tags as tag (tag.id)}
							<button
								type="button"
								class="text-xs font-medium px-2.5 py-1 rounded-full border cursor-pointer transition-[background-color,color] {formTags.includes(tag.id) ? 'border-primary bg-primary text-on-primary' : 'border-outline-variant bg-transparent text-on-surface-variant hover:bg-surface-container-high'}"
								onclick={() => {
									const i = formTags.indexOf(tag.id);
									if (i === -1) formTags.push(tag.id);
									else formTags.splice(i, 1);
								}}
							>
								{tag.name}
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<div>
				<span class="block text-sm font-semibold text-on-surface-variant mb-2">Reference content (optional)</span>
				{#if loadingOptions}
					<div class="h-16 bg-surface-container-high rounded animate-pulse"></div>
				{:else if content.length === 0}
					<p class="text-xs text-on-surface-variant">No published content to reference.</p>
				{:else}
					<div class="max-h-40 overflow-y-auto border border-outline-variant rounded-md divide-y divide-outline-variant">
						{#each content as item (item.id)}
							<label class="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-surface-container-high">
								<input
									type="checkbox"
									class="accent-primary"
									checked={formContentIds.includes(item.id)}
									onchange={() => {
										const i = formContentIds.indexOf(item.id);
										if (i === -1) formContentIds.push(item.id);
										else formContentIds.splice(i, 1);
									}} />
								<span class="text-sm text-on-surface truncate">{item.title}</span>
							</label>
						{/each}
					</div>
				{/if}
			</div>

			<div class="flex justify-end gap-3 pt-2">
				<Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
				<Button type="submit" disabled={submitting || !formValid}>
					{submitting ? "Generating…" : "Generate"}
				</Button>
			</div>
		</form>
	</div>
</div>
