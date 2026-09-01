<script lang="ts">
    import type { Snippet } from "svelte";

    interface StatusBreakdown {
        total: number;
        completed: number;
        inProgress: number;
        overdue: number;
        pending: number;
    }

    interface Segment {
        label: string;
        value: number;
        color: string;
        dot: string;
    }

    interface Props {
        title: string;
        breakdown: StatusBreakdown;
        href?: (label: string) => string | undefined;
        emptyMessage: string;
        children?: Snippet;
    }

    const { title, breakdown, href, emptyMessage, children }: Props = $props();

    const segments = $derived<Segment[]>([
        { label: "Completed", value: breakdown.completed, color: "bg-primary", dot: "bg-primary" },
        { label: "In Progress", value: breakdown.inProgress, color: "bg-tertiary", dot: "bg-tertiary" },
        { label: "Overdue", value: breakdown.overdue, color: "bg-error", dot: "bg-error" },
        {
            label: "Pending",
            value: breakdown.pending,
            color: "bg-surface-container-highest",
            dot: "bg-surface-container-highest",
        },
    ]);

    const visibleSegments = $derived(segments.filter(s => s.value > 0));
</script>

<div class="bg-surface-container rounded-md p-6">
    <h3 class="font-display text-base font-semibold text-fg mb-4">{title}</h3>

    {#if breakdown.total > 0}
        <div class="flex items-center gap-4 mb-4">
            <div class="flex-1">
                <div class="flex h-2 rounded-full overflow-hidden bg-surface-container-high">
                    {#each visibleSegments as seg}
                        <div class="h-full {seg.color}" style="width: {(seg.value / breakdown.total) * 100}%"></div>
                    {/each}
                </div>
            </div>
            <span class="text-sm font-semibold text-fg whitespace-nowrap">
                {breakdown.total} total
            </span>
        </div>

        <div class="flex flex-wrap gap-4 mb-4">
            {#each segments as seg}
                {@const link = href?.(seg.label)}
                {#if link}
                    <a href={link} class="flex items-center gap-2 hover:opacity-80 no-underline">
                        <span class="w-2.5 h-2.5 rounded-full {seg.dot}"></span>
                        <span class="text-xs text-on-surface-variant">
                            {seg.value}
                            {seg.label}
                        </span>
                    </a>
                {:else}
                    <div class="flex items-center gap-2">
                        <span class="w-2.5 h-2.5 rounded-full {seg.dot}"></span>
                        <span class="text-xs text-on-surface-variant">
                            {seg.value}
                            {seg.label}
                        </span>
                    </div>
                {/if}
            {/each}
        </div>
    {:else}
        <p class="text-sm text-on-surface-variant">{emptyMessage}</p>
    {/if}

    {#if children}
        {@render children()}
    {/if}
</div>
