<script lang="ts">
    import { ChevronLeft, ChevronRight } from "@lucide/svelte";

    interface Props {
        page: number;
        limit: number;
        total: number;
        onPageChange: (page: number) => void;
    }

    let { page, limit, total, onPageChange }: Props = $props();

    const hasNext = $derived(total === limit);
    const hasPrev = $derived(page > 1);
    const rangeStart = $derived(total === 0 ? 0 : (page - 1) * limit + 1);
    const rangeEnd = $derived((page - 1) * limit + total);
</script>

{#if total > 0 || page > 1}
    <div class="flex items-center justify-between gap-4 py-4">
        <p class="text-xs text-on-surface-variant">
            {#if total === 0}
                No results
            {:else}
                Showing {rangeStart}–{rangeEnd}
            {/if}
        </p>
        <div class="flex items-center gap-2">
            <button
                type="button"
                class="inline-flex items-center justify-center w-8 h-8 rounded-xs border border-outline-variant text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                disabled={!hasPrev}
                onclick={() => onPageChange(page - 1)}
                aria-label="Previous page"
            >
                <ChevronLeft size={16} />
            </button>
            <span class="text-xs font-semibold text-on-surface min-w-8 text-center tabular-nums">
                {page}
            </span>
            <button
                type="button"
                class="inline-flex items-center justify-center w-8 h-8 rounded-xs border border-outline-variant text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                disabled={!hasNext}
                onclick={() => onPageChange(page + 1)}
                aria-label="Next page"
            >
                <ChevronRight size={16} />
            </button>
        </div>
    </div>
{/if}
