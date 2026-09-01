<script lang="ts">
    import { type Snippet } from "svelte";
    import type { ClassValue } from "svelte/elements";

    interface Props {
        children: Snippet;
        expanded: boolean;
        orientation: "vertical" | "horizontal";
        classOuter?: ClassValue;
        classInner?: ClassValue;
    }

    const { children, expanded, orientation, classInner, classOuter }: Props = $props();
</script>

{#if orientation === "horizontal"}
    <div class="grid grid-cols-[0fr] overflow-clip {expanded ? 'grid-cols-[1fr]' : ''} {classOuter}">
        <div class="overflow-clip min-w-0 whitespace-nowrap {classInner}">
            {@render children()}
        </div>
    </div>
{:else}
    <div class="grid grid-rows-[0fr] overflow-clip {expanded ? 'grid-rows-[1fr]' : ''} {classOuter}">
        <div class="overflow-hidden {classInner}">
            {@render children()}
        </div>
    </div>
{/if}
