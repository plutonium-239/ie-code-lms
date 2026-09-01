<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        children: Snippet;
    }

    const { children }: Props = $props();
</script>

<div class="font-display text-[13px] font-bold uppercase tracking-[0.1em] text-primary mb-3">
    {@render children()}
</div>
