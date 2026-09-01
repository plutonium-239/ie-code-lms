<script lang="ts">
    import { contentTypeValues, publishStatusValues } from "@lms/shared/enums";
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import { Plus, Search } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import FilterPills from "@/lib/components/FilterPills.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import Pagination from "@/lib/components/Pagination.svelte";
    import SearchInput from "@/lib/components/SearchInput.svelte";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import TagDisplay from "@/lib/components/TagDisplay.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import ContentForm from "@/lib/content/ContentForm.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { p } from "@/stores/router";
    import { statusValue } from "@/utils";

    type Content = z.infer<typeof ContentSchema>;

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    const PAGE_SIZE = 24;

    // Content list + UI state
    let items = $state<Content[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);

    let searchValue = $state("");
    let activeType = $state("all");
    let activeStatus = $state("all");
    let page = $state(1);
    let showCreateForm = $state(false);

    // Debounced search — the fetch $effect watches debouncedSearch, but the debounce itself is event-driven (onSearch)
    let debouncedSearch = $state("");
    let searchTimer: ReturnType<typeof setTimeout> | undefined;

    const typeFilters = [{ value: "all", label: "All" }, ...contentTypeValues.map(v => ({ value: v, label: v }))];
    const statusFilters = [{ value: "all", label: "All" }, ...publishStatusValues.map(v => ({ value: v, label: v }))];

    const TYPE_ICONS: Record<string, string> = {
        Video: '<polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" ry="2" />',
        Presentation: '<path d="M2 3h20v14H2z" /><path d="M8 21h8M12 17v4" />',
        PDF: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" />',
        Document:
            '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" />',
        Spreadsheet:
            '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M8 13h2M8 17h2M14 13h2M14 17h2" />',
        "Embedded Link":
            '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />',
        Image: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" />',
    };

    const DIFFICULTY_STYLES: Record<string, string> = {
        Beginner: "bg-primary-container text-on-primary-container",
        Intermediate: "bg-tertiary-container text-on-tertiary-container",
        Advanced: "bg-error-container text-on-error-container",
    };

    // Refetch whenever any filter or page changes — all filtering is server-side
    $effect(() => {
        void fetchContent();
    });

    async function fetchContent() {
        loading = true;
        loadError = null;
        try {
            const res = await client.content.process.$get({
                param: { process_id: process.id },
                query: {
                    page,
                    limit: PAGE_SIZE,
                    ...(debouncedSearch.trim() && { query: debouncedSearch.trim() }),
                    ...(activeType !== "all" && { type: activeType as Content["type"] }),
                    ...(activeStatus !== "all" && { status: activeStatus as Content["status"] }),
                },
            });
            if (res.status === 200) items = res.data as Content[];
            else loadError = "Failed to load content.";
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    function formatDuration(mins?: number | null): string {
        if (!mins) return "—";
        if (mins < 60) return `${mins} min`;
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        return m ? `${h}h ${m}m` : `${h}h`;
    }

    function detailHref(item: Content): string {
        return p("/manage/process/:processCode/content/:contentId", {
            params: { processCode: process.code, contentId: item.id },
        });
    }
</script>

<svelte:head>
    <title>Content Library — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <PageHeader
        title="Content Library"
        subtitle="Browse the Process's training materials. Drafts stay hidden from trainees until published."
    />

    <div class="flex flex-wrap items-center gap-4 mb-8">
        <TextInput
            class="max-w-60"
            value={searchValue}
            placeholder="Search by title…"
            aria-label="Search content"
            preIcon={Search}
            oninput={v => {
                searchValue = v;
                page = 1;
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => (debouncedSearch = v), 300);
            }}
        />
        <FilterPills
            options={typeFilters}
            active={activeType}
            label="Type"
            ariaLabel="Filter by content type"
            onselect={v => {
                activeType = v;
                page = 1;
            }}
        />
        <FilterPills
            options={statusFilters}
            active={activeStatus}
            label="Status"
            ariaLabel="Filter by publication status"
            onselect={v => {
                activeStatus = v;
                page = 1;
            }}
        />
        <Button class="ml-auto" onclick={() => (showCreateForm = true)}>
            <Plus size={18} />
            Create Content
        </Button>
    </div>

    {#if loading}
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {#each Array(6) as _}
                <div class="bg-surface-container rounded-md p-6 animate-pulse">
                    <div class="h-10 bg-surface-container-high rounded w-1/3 mb-4"></div>
                    <div class="h-5 bg-surface-container-high rounded w-3/4 mb-2"></div>
                    <div class="h-3 bg-surface-container-high rounded w-1/2 mb-4"></div>
                    <div class="h-2 bg-surface-container-high rounded w-full"></div>
                </div>
            {/each}
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else if items.length === 0}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">No content matches your filters.</p>
        </div>
    {:else}
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {#each items as item (item.id)}
                <a
                    href={detailHref(item)}
                    class="group bg-surface-container rounded-md p-6 border border-outline-variant hover:border-primary transition-colors no-underline flex flex-col"
                >
                    <div class="flex items-center justify-between mb-4">
                        <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
                            <svg
                                class="w-4 h-4 stroke-current fill-none"
                                stroke-width="1.6"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                            >
                                {@html TYPE_ICONS[item.type] ?? TYPE_ICONS.Document}
                            </svg>
                            {item.type}
                        </span>
                        <StatusBadge status={statusValue(item.status)} label={item.status} />
                    </div>

                    <h3
                        class="font-display text-base font-semibold text-fg mb-1 group-hover:text-primary transition-colors"
                    >
                        {item.title}
                    </h3>
                    <p class="text-sm text-on-surface-variant line-clamp-2 mb-3 flex-1">
                        {item.description ?? "No description provided."}
                    </p>

                    {#if item.tags.length > 0}
                        <div class="mb-3">
                            <TagDisplay tags={item.tags} max={4} size="sm" />
                        </div>
                    {/if}

                    <div class="flex items-center justify-between">
                        <span
                            class="text-xs font-semibold px-2 py-0.5 rounded-full {DIFFICULTY_STYLES[
                                item.difficultyLevel
                            ] ?? ''}"
                        >
                            {item.difficultyLevel}
                        </span>
                        <span class="text-xs text-on-surface-variant">{formatDuration(item.duration)}</span>
                    </div>
                </a>
            {/each}
        </div>
        <Pagination {page} limit={PAGE_SIZE} total={items.length} onPageChange={p => (page = p)} />
    {/if}
</div>

{#if showCreateForm}
    <ContentForm
        mode="create"
        processId={process.id}
        onClose={() => (showCreateForm = false)}
        onSaved={async () => {
            await fetchContent();
        }}
    />
{/if}
