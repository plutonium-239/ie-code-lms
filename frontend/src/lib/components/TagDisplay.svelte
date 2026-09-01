<script lang="ts">
    import type { TagSchema } from "@lms/shared/spec/tag.spec";
    import type { z } from "zod";

    type Tag = z.infer<typeof TagSchema>;

    interface Props {
        tags: Tag[];
        max?: number;
        size?: "sm" | "md";
    }

    let { tags, max, size = "md" }: Props = $props();

    const shown = $derived(max ? tags.slice(0, max) : tags);
    const overflow = $derived(max ? Math.max(0, tags.length - max) : 0);

    const sizeClasses = $derived(size === "sm" ? "text-[11px] px-2 py-0.5" : "text-xs px-2.5 py-1");
</script>

{#if tags.length > 0}
    <div class="flex flex-wrap items-center gap-1.5">
        {#each shown as tag (tag.id)}
            <span class="font-medium rounded-sm {sizeClasses} bg-primary text-surface shadow">
                <!-- class="font-medium rounded-sm {sizeClasses} bg-[hsla(from_var(--tag-color)_h_25%_l/20%)] text-(--tag-color) " -->
                <!-- style="--tag-color: {tag.color}" -->
                {tag.name}
            </span>
        {/each}
        {#if overflow > 0}
            <span class="text-[11px] text-on-surface-variant px-1">+{overflow}</span>
        {/if}
    </div>
{/if}
