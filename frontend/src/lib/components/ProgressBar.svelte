<script lang="ts">
    interface Props {
        progress: number;
        showText?: string;
        items?: string;
    }

    const { progress, showText, items }: Props = $props();

    const clamped = $derived(Math.min(100, Math.max(0, progress)));
</script>

{#if showText || items}
    <div>
        <div class="h-1 bg-surface-container-high rounded-xs overflow-hidden" aria-label="Progress: {clamped}%">
            <div class="h-full bg-primary rounded-xs" style="width: {clamped}%" aria-hidden="true"></div>
        </div>
        <div class="flex justify-between mt-1.5 font-mono text-xs text-on-surface-variant">
            {#if showText}<span>{showText}</span>{/if}
            {#if items}<span>{items}</span>{/if}
        </div>
    </div>
{:else}
    <div class="h-1 bg-surface-container-high rounded-xs overflow-hidden" aria-label="Progress: {clamped}%">
        <div class="h-full bg-primary rounded-xs" style="width: {clamped}%" aria-hidden="true"></div>
    </div>
{/if}
