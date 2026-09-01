<script lang="ts">
    import type { TagSchema } from "@lms/shared/spec/tag.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";

    import PopoverPanel from "./PopoverPanel.svelte";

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
        query.trim() ? available.filter(t => t.name.toLowerCase().includes(query.toLowerCase().trim())) : available,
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

    // Finalize flow: create any staged uncommitted tags via the API and merge them into the selection. Bound to the bindable `finalizeTags` prop so the parent can trigger it before saving. The warning box above the input surfaces what will be created — no confirmation modal.
    async function commitTags(): Promise<Tag[]> {
        if (uncommitted.length === 0) return selected;

        try {
            const res = await client.tag.create.$post({
                json: { processId, tags: uncommitted.map(t => ({ name: t.name })) },
            });
            if (res.status === 201) {
                const created = res.data;
                uncommitted = [];
                selected = [...selected, ...created];
            }
        } catch {
            // Non-critical — leave uncommitted staged so the user can retry.
        }
        return selected;
    }

    // Expose commitTags as the bindable finalizeTags prop.
    finalizeTags = commitTags;
</script>

{#if label}
    <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">{label}</span>
{/if}

<!-- : Inline warning listing staged-but-not-yet-created tags, shown until the parent finalizes the save -->
{#if uncommitted.length > 0}
    <div
        class="flex flex-wrap items-center gap-1.5 mb-1.5 px-3 py-2 rounded-md border border-warning/40 bg-warning-container/15 text-on-warning-container"
    >
        <span class="text-xs font-medium me-1">These new tags will be created on submission:</span>
        {#each uncommitted as tag (tag.localId)}
            <span
                class="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-warning-container/30 border border-dashed border-warning/50"
            >
                {tag.name}
                {#if !disabled}
                    <button
                        type="button"
                        class="hover:text-error cursor-pointer"
                        onclick={() => removeUncommitted(tag.localId)}
                        aria-label="Remove {tag.name}"
                    >
                        <svg
                            width="10"
                            height="10"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="3"
                        >
                            <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                    </button>
                {/if}
            </span>
        {/each}
    </div>
{/if}

<div bind:this={containerEl}>
    <div
        class="flex flex-wrap items-center gap-1.5 min-h-10 w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md p-2.5 focus-within:outline-2 focus-within:outline-primary focus-within:border-primary transition-[border-color,box-shadow] duration-100 {disabled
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
                        <svg
                            width="10"
                            height="10"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="3"
                        >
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
                        <svg
                            width="10"
                            height="10"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="3"
                        >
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
            oninput={() => {
                open = true;
                activeIndex = -1;
            }}
            onkeydown={handleKeydown}
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-controls="tag-listbox"
        />
    </div>

    <PopoverPanel
        {open}
        source={containerEl}
        onDismiss={() => (open = false)}
        id="tag-listbox"
        role="listbox"
        class="mt-2 max-h-56 overflow-y-auto bg-surface-container border border-outline-variant rounded-md shadow-lg"
    >
        {#if visibleSuggestions.length > 0 || canCreate}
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
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color: {tag.color}"></span>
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
                    <svg
                        class="w-4 h-4 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                    >
                        <path d="M12 5v14M5 12h14" />
                    </svg>
                    <span>Create tag: <strong>{query.trim()}</strong></span>
                </button>
            {/if}
        {:else if query.trim()}
            <div class="px-3 py-2 text-sm text-on-surface-variant">No matching tags.</div>
        {/if}
    </PopoverPanel>
</div>
