<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        ariaLabelledBy?: string;
        class?: string;
        children: Snippet;
    }

    const { ariaLabelledBy, class: extra = "", children }: Props = $props();
</script>

<div
    class="bg-surface-container text-fg border border-outline-variant rounded-md p-6 {extra}"
    aria-labelledby={ariaLabelledBy}
>
    {@render children()}
</div>
