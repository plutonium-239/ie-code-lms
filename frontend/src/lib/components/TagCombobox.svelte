<script lang="ts">
	import type { TagSchema } from "@lms/shared/spec/tag.spec";
	import type { z } from "zod";
	import { client } from "@/api/api-client";

	type Tag = z.infer<typeof TagSchema>;

	type UncommittedTag = { name: string; localId: string };

	interface Props {
		processId: string;
		selected: Tag[];
		label?: string;
		placeholder?: string;
		disabled?: boolean;
		allowCreation?: boolean;
		finalizeTags?: () => Promise<Tag[]>;
	}

	let {
		processId,
		selected = $bindable(),
		label,
		placeholder = "Search tags…",
		disabled = false,
		allowCreation = false,
		finalizeTags = $bindable(),
	}: Props = $props();

	// Available tags loaded for this process (suggestions source); `uncommitted` holds staged-but-not-yet-created tags the user typed inline
	let available = $state<Tag[]>([]);
	let uncommitted = $state<UncommittedTag[]>([]);
	let query = $state("");
	let open = $state(false);
	let activeIndex = $state(-1);
	let inputEl: HTMLInputElement | undefined = $state();
	let containerEl: HTMLDivElement | undefined = $state();

	// Confirm-modal state for the finalize flow. `finalizePromise` holds the resolver from the await new Promise inside commitTags; it's invoked by handleConfirm to unblock the caller.
	let confirmOpen = $state(false);
	let finalizePromise: ((tags: Tag[]) => void) | null = null;

	// Load available tags for this process on mount and whenever processId changes
	$effect(() => {
		void fetchTags();
	});

	// Fetch the process's tags to populate suggestions; failure is non-critical (combobox just shows no suggestions)
	async function fetchTags() {
		try {
			const res = await client.tag.process.$get({ param: { process_id: processId }, query: {} });
			if (res.status === 200) available = res.data;
		} catch {
			// Non-critical — combobox just shows no suggestions.
		}
	}

	// Derived sets + lists used to filter the dropdown: selectedIds excludes committed tags, uncommittedNames excludes staged ones, visibleSuggestions is what the dropdown actually shows (capped at 8)
	const selectedIds = $derived(new Set(selected.map(t => t.id)));
	const uncommittedNames = $derived(new Set(uncommitted.map(t => t.name.toLowerCase())));

	const matchingSuggestions = $derived(
		query.trim()
			? available.filter(t => t.name.toLowerCase().includes(query.toLowerCase().trim()))
			: available,
	);

	const visibleSuggestions = $derived(
		matchingSuggestions
			.filter(t => !selectedIds.has(t.id) && !uncommittedNames.has(t.name.toLowerCase()))
			.slice(0, 8),
	);

	// Whether the current query can be turned into a new uncommitted tag (creation enabled by the parent, non-empty, not already selected/staged, and not an existing tag)
	const canCreate = $derived(
		allowCreation &&
		query.trim().length > 0 &&
		!uncommittedNames.has(query.toLowerCase().trim()) &&
		!available.some(t => t.name.toLowerCase() === query.toLowerCase().trim()),
	);

	// Total focusable dropdown items (suggestions + optional "create new" entry) for keyboard navigation bounds
	const totalItems = $derived(visibleSuggestions.length + (canCreate ? 1 : 0));

	// Append an existing tag to the selection, reset the query, and refocus the input
	function selectTag(tag: Tag) {
		selected = [...selected, tag];
		query = "";
		activeIndex = -1;
		open = false;
		inputEl?.focus();
	}

	// Stage a new tag (typed in the query) as uncommitted so it can be created on finalize via commitTags
	function createUncommitted() {
		const name = query.trim();
		if (!name) return;
		uncommitted = [...uncommitted, { name, localId: `local-${crypto.randomUUID()}` }];
		query = "";
		activeIndex = -1;
		open = false;
		inputEl?.focus();
	}

	// Remove an already-committed tag from the selection by its id
	function removeCommitted(tagId: string) {
		selected = selected.filter(t => t.id !== tagId);
		inputEl?.focus();
	}

	// Remove a staged uncommitted tag by its local id
	function removeUncommitted(localId: string) {
		uncommitted = uncommitted.filter(t => t.localId !== localId);
		inputEl?.focus();
	}

	// Keyboard navigation: arrows to move focus through the dropdown, Enter to select/create the highlighted item, Backspace on empty query to remove the last tag, Escape to close
	function handleKeydown(e: KeyboardEvent) {
		if (disabled) return;
		if (e.key === "ArrowDown") {
			e.preventDefault();
			open = true;
			activeIndex = Math.min(activeIndex + 1, totalItems - 1);
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			activeIndex = Math.max(activeIndex - 1, 0);
		} else if (e.key === "Enter") {
			e.preventDefault();
			if (open && activeIndex >= 0) {
				if (activeIndex < visibleSuggestions.length) {
					selectTag(visibleSuggestions[activeIndex]);
				} else if (canCreate) {
					createUncommitted();
				}
			}
		} else if (e.key === "Backspace" && query === "") {
			if (uncommitted.length > 0) {
				removeUncommitted(uncommitted[uncommitted.length - 1].localId);
			} else if (selected.length > 0) {
				removeCommitted(selected[selected.length - 1].id);
			}
		} else if (e.key === "Escape") {
			open = false;
			query = "";
		}
	}

	// Close the dropdown when focus leaves the combobox container; the short timeout lets a click on a suggestion register before the blur fires
	function handleBlur() {
		setTimeout(() => {
			if (containerEl && !containerEl.contains(document.activeElement)) {
				open = false;
			}
		}, 150);
	}

	// Comma-joined names of uncommitted tags, shown in the confirm modal
	const uncommittedSummary = $derived(uncommitted.map(t => t.name).join(", "));

	// Finalize flow: if there are uncommitted tags, show the confirm modal and wait for the user's decision; on confirm, create them via the API and merge into the selection. Bound to the bindable `finalizeTags` prop so the parent can trigger it before saving.
	async function commitTags(): Promise<Tag[]> {
		if (uncommitted.length === 0) return selected;

		// Open the confirm modal and wait for the user's decision.
		const decision = await new Promise<boolean>(resolve => {
			confirmOpen = true;
			finalizePromise = (tags: Tag[]) => {
				finalizePromise = null;
				confirmOpen = false;
				resolve(true);
			};
			// The reject path (cancel button):
			confirmCancel = () => {
				finalizePromise = null;
				confirmOpen = false;
				resolve(false);
			};
		});

		if (!decision) return selected;

		try {
			const res = await client.tag.create.$post({
				json: {
					processId,
					tags: uncommitted.map(t => ({ name: t.name })),
				},
			});
			if (res.status === 201) {
				const created = res.data;
				uncommitted = [];
				selected = [...selected, ...created];
				return selected;
			}
			return selected;
		} catch {
			return selected;
		}
	}

	// Cancel handler assigned inside commitTags' Promise to resolve the decision as false; reassigned each time the modal opens
	let confirmCancel: () => void = () => {};

	// Resolve the finalize promise as "confirmed" so commitTags proceeds with API creation
	function handleConfirm() {
		finalizePromise?.([]);
	}

	// Resolve the finalize promise as "cancelled" so commitTags returns the current selection unchanged
	function handleCancel() {
		confirmCancel();
	}

	// Expose commitTags as the bindable finalizeTags prop.
	finalizeTags = commitTags;
</script>

{#if label}
	<span class="block text-sm font-semibold text-on-surface-variant mb-1.5">{label}</span>
{/if}

<div
	bind:this={containerEl}
	class="relative"
>
	<div
		class="flex flex-wrap items-center gap-1.5 min-h-10 w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2 px-2.5 focus-within:outline-2 focus-within:outline-primary focus-within:border-primary transition-[border-color,box-shadow] duration-100 {disabled
			? 'opacity-50 cursor-not-allowed'
			: ''}"
	>
		{#each selected as tag (tag.id)}
			<span
				class="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full"
				style="background-color: {tag.color}22; color: {tag.color}"
			>
				{tag.name}
				{#if !disabled}
					<button
						type="button"
						class="hover:text-error cursor-pointer"
						onclick={() => removeCommitted(tag.id)}
						aria-label="Remove {tag.name}"
					>
						<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
							<path d="M18 6 6 18M6 6l12 12" />
						</svg>
					</button>
				{/if}
			</span>
		{/each}
		{#each uncommitted as tag (tag.localId)}
			<span
				class="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border border-dashed border-outline-variant text-on-surface-variant bg-surface-container-high"
			>
				{tag.name}
				{#if !disabled}
					<button
						type="button"
						class="hover:text-error cursor-pointer"
						onclick={() => removeUncommitted(tag.localId)}
						aria-label="Remove {tag.name}"
					>
						<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
							<path d="M18 6 6 18M6 6l12 12" />
						</svg>
					</button>
				{/if}
			</span>
		{/each}
		<input
			bind:this={inputEl}
			bind:value={query}
			{disabled}
			{placeholder}
			class="flex-1 min-w-20 bg-transparent text-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none"
			onfocus={() => (open = true)}
			oninput={() => { open = true; activeIndex = -1; }}
			onkeydown={handleKeydown}
			onblur={handleBlur}
			role="combobox"
			aria-expanded={open}
			aria-autocomplete="list"
			aria-controls="tag-listbox" />
	</div>

	{#if open && (visibleSuggestions.length > 0 || canCreate)}
		<div
			id="tag-listbox"
			class="absolute z-50 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-surface-container border border-outline-variant rounded-md shadow-lg"
			role="listbox"
		>
			{#each visibleSuggestions as tag, i (tag.id)}
				<button
					type="button"
					class="w-full flex items-center gap-2 px-3 py-2 text-sm text-fg text-left hover:bg-surface-container-high cursor-pointer transition-colors {i ===
					activeIndex
						? 'bg-surface-container-high'
						: ''}"
					onclick={() => selectTag(tag)}
					role="option"
					aria-selected={i === activeIndex}
					onmouseenter={() => (activeIndex = i)}
				>
					<span
						class="w-2.5 h-2.5 rounded-full shrink-0"
						style="background-color: {tag.color}"
					></span>
					<span class="truncate">{tag.name}</span>
				</button>
			{/each}
			{#if canCreate}
				<button
					type="button"
					class="w-full flex items-center gap-2 px-3 py-2 text-sm text-primary text-left hover:bg-surface-container-high cursor-pointer transition-colors border-t border-outline-variant {visibleSuggestions.length ===
					activeIndex
						? 'bg-surface-container-high'
						: ''}"
					onclick={createUncommitted}
					role="option"
					aria-selected={visibleSuggestions.length === activeIndex}
					onmouseenter={() => (activeIndex = visibleSuggestions.length)}
				>
					<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
						<path d="M12 5v14M5 12h14" />
					</svg>
					<span>Create tag: <strong>{query.trim()}</strong></span>
				</button>
			{/if}
		</div>
	{/if}

	{#if open && query.trim() && visibleSuggestions.length === 0 && !canCreate}
		<div class="absolute z-50 left-0 right-0 mt-1 bg-surface-container border border-outline-variant rounded-md shadow-lg px-3 py-2 text-sm text-on-surface-variant">
			No matching tags.
		</div>
	{/if}
</div>

<!-- Confirm modal for creating new tags -->
{#if confirmOpen}
	<div
		class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
		role="presentation"
	>
		<div
			class="w-full max-w-md bg-surface-container border border-outline-variant rounded-md p-6"
			role="dialog"
			aria-modal="true"
			aria-labelledby="confirm-create-tags"
			tabindex="-1"
		>
			<h3 id="confirm-create-tags" class="font-display text-lg font-bold text-fg mb-4">
				Create new tags?
			</h3>
			<p class="text-sm text-on-surface-variant leading-relaxed mb-6">
				The following tags will be created:
			</p>
			<div class="flex flex-wrap gap-2 mb-6">
				{#each uncommitted as tag (tag.localId)}
					<span
						class="text-xs font-medium px-2.5 py-1 rounded-full border border-dashed border-outline-variant text-on-surface-variant bg-surface-container-high"
					>
						{tag.name}
					</span>
				{/each}
			</div>
			<div class="flex justify-end gap-3">
				<button
					type="button"
					class="px-4 h-10 text-sm font-bold border border-secondary text-secondary rounded-md hover:bg-secondary/8 cursor-pointer transition-colors"
					onclick={handleCancel}
				>
					Cancel
				</button>
				<button
					type="button"
					class="px-4 h-10 text-sm font-bold bg-primary text-on-primary rounded-md hover:brightness-92 cursor-pointer transition-[filter] duration-100"
					onclick={handleConfirm}
				>
					Create tags
				</button>
			</div>
		</div>
	</div>
{/if}
