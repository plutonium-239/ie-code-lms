<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        text: string;
        label?: string;
        accept?: string;
        file?: File | null;
        previewUrl?: string | null;
        error?: string;
        disabled?: boolean;
        icon?: Snippet;
        onselect?: (file: File) => void;
        onclear?: () => void;
    }

    const {
        text,
        label,
        accept,
        file = null,
        previewUrl = null,
        error,
        disabled = false,
        icon,
        onselect,
        onclear,
    }: Props = $props();

    let inputEl: HTMLInputElement | undefined = $state();

    function handleChange(e: Event) {
        const selected = (e.target as HTMLInputElement).files?.[0];
        if (selected) onselect?.(selected);
        if (inputEl) inputEl.value = "";
    }
</script>

{#if label}
    <span class="block text-sm font-semibold text-on-surface-variant mb-1.5">{label}</span>
{/if}

<input bind:this={inputEl} type="file" {accept} class="hidden" onchange={handleChange} {disabled} />

{#if file || previewUrl}
    <div class="flex items-center gap-3 bg-surface-container-lowest border border-outline-variant rounded-md p-2.5">
        {#if previewUrl}
            <img src={previewUrl} alt="" class="w-14 h-14 rounded-md object-cover shrink-0" />
        {/if}
        {#if file}
            <span class="flex-1 min-w-0 text-sm text-fg truncate">{file.name}</span>
        {/if}
        <button
            type="button"
            class="text-on-surface-variant hover:text-error cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            onclick={onclear}
            aria-label="Remove file"
            {disabled}
        >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6 6 18M6 6l12 12" />
            </svg>
        </button>
    </div>
{:else}
    <button
        type="button"
        class="w-full flex items-center justify-center gap-2.5 bg-surface-container-lowest border border-dashed border-outline-variant rounded-md py-4 px-3 text-sm text-on-surface-variant hover:border-primary hover:text-primary transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        onclick={() => inputEl?.click()}
        {disabled}
    >
        {#if icon}
            {@render icon()}
        {:else}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 16V4m0 0-4 4m4-4 4 4M4 20h16" />
            </svg>
        {/if}
        <span>{text}</span>
    </button>
{/if}

{#if error}
    <p class="text-xs text-error mt-1.5">{error}</p>
{/if}
