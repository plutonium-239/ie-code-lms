<script lang="ts">
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";

    import PopoverPanel from "./PopoverPanel.svelte";

    type Content = z.infer<typeof ContentSchema>;

    interface Props {
        processId: string;
        selected: Content[];
        label?: string;
        placeholder?: string;
        disabled?: boolean;
    }

    let {
        processId,
        selected = $bindable(),
        label,
        placeholder = "Search content…",
        disabled = false,
    }: Props = $props();

    // Available content loaded for this process (suggestions source)
    let available = $state<Content[]>([]);
    let query = $state("");
    let open = $state(false);
    let activeIndex = $state(-1);
    let inputEl: HTMLInputElement | undefined = $state();
    let containerEl: HTMLDivElement | undefined = $state();

    // Load published content for this process on mount and whenever processId changes; failure is non-critical (combobox just shows no suggestions)
    $effect(() => {
        void fetchContent();
    });

    async function fetchContent() {
        try {
            const res = await client.content.process.$get({ param: { process_id: processId }, query: {} });
            if (res.status === 200) available = (res.data as Content[]).filter(c => c.status === "Published");
        } catch {
            // Non-critical — combobox just shows no suggestions.
        }
    }

    // Derived set + filtered list used to build the dropdown: selectedIds excludes already-picked content, visibleSuggestions is what the dropdown shows (capped at 8)
    const selectedIds = $derived(new Set(selected.map(c => c.id)));

    const matchingSuggestions = $derived(
        query.trim() ? available.filter(c => c.title.toLowerCase().includes(query.toLowerCase().trim())) : available,
    );

    const visibleSuggestions = $derived(matchingSuggestions.filter(c => !selectedIds.has(c.id)).slice(0, 8));

    const totalItems = $derived(visibleSuggestions.length);

    // Append a content item to the selection, reset the query, and refocus the input
    function selectContent(item: Content) {
        selected = [...selected, item];
        query = "";
        activeIndex = -1;
        open = false;
        inputEl?.focus();
    }

    // Remove a selected content item by its id
    function removeSelected(contentId: string) {
        selected = selected.filter(c => c.id !== contentId);
        inputEl?.focus();
    }

    // Keyboard navigation: arrows to move focus through the dropdown, Enter to select the highlighted item, Backspace on empty query to remove the last selection, Escape to close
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
            if (open && activeIndex >= 0 && activeIndex < visibleSuggestions.length) {
                selectContent(visibleSuggestions[activeIndex]);
            }
        } else if (e.key === "Backspace" && query === "") {
            if (selected.length > 0) {
                removeSelected(selected[selected.length - 1].id);
            }
        } else if (e.key === "Escape") {
            open = false;
            query = "";
        }
    }
</script>

{#if label}
    <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">{label}</span>
{/if}

<div bind:this={containerEl}>
    <div
        class="flex flex-wrap items-center gap-1.5 min-h-10 w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2 px-2.5 focus-within:outline-2 focus-within:outline-primary focus-within:border-primary transition-[border-color,box-shadow] duration-100 {disabled
            ? 'opacity-50 cursor-not-allowed'
            : ''}"
    >
        {#each selected as item (item.id)}
            <span
                class="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container"
            >
                {item.title}
                {#if !disabled}
                    <button
                        type="button"
                        class="hover:text-error cursor-pointer"
                        onclick={() => removeSelected(item.id)}
                        aria-label="Remove {item.title}"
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
            aria-controls="content-listbox"
        />
    </div>

    <PopoverPanel
        {open}
        source={containerEl}
        onDismiss={() => (open = false)}
        id="content-listbox"
        role="listbox"
        class="mt-1 max-h-56 overflow-y-auto bg-surface-container border border-outline-variant rounded-md shadow-lg"
    >
        {#if visibleSuggestions.length > 0}
            {#each visibleSuggestions as item, i (item.id)}
                <button
                    type="button"
                    class="w-full flex items-center gap-2 px-3 py-2 text-sm text-fg text-left hover:bg-surface-container-high cursor-pointer transition-colors {i ===
                    activeIndex
                        ? 'bg-surface-container-high'
                        : ''}"
                    onclick={() => selectContent(item)}
                    role="option"
                    aria-selected={i === activeIndex}
                    onmouseenter={() => (activeIndex = i)}
                >
                    <span class="truncate">{item.title}</span>
                    <span class="ml-auto text-xs text-on-surface-variant shrink-0">{item.type}</span>
                </button>
            {/each}
        {:else if query.trim()}
            <div class="px-3 py-2 text-sm text-on-surface-variant">No matching content.</div>
        {/if}
    </PopoverPanel>
</div>
