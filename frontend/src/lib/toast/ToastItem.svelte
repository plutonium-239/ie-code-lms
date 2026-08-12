<script lang="ts">
    import type { ToastParams, ToastType } from "@/lib/toast/toast.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    let {
        params,
        paused = false,
    }: {
        params: ToastParams;
        paused?: boolean;
    } = $props();

    // classes per toast type.
    const typeBg: Record<ToastType, string> = {
        info: "bg-tertiary-container text-on-tertiary-container",
        success: "bg-primary-container text-on-primary-container",
        error: "bg-error-container text-on-error-container",
        warning: "bg-orange-500 text-black",
        loading: "bg-secondary-container text-on-secondary-container",
    };

    function dismiss() {
        toast.dismiss(params.id);
    }
</script>

<div
    id={params.id}
    data-state={paused ? "paused" : "active"}
    data-type={params.type}
    role="status"
    aria-atomic="true"
    class="{typeBg[params.type]} flex w-fit ml-auto relative overflow-hidden shadow-lg pointer-events-auto rounded-md"
>
    <div class="[writing-mode:vertical-lr] rotate-180 text-center text-xs font-mono bg-black/15">{params.type.toUpperCase().slice(0,4)}</div>
    <div class="flex items-center gap-3 py-3 pr-4 pl-3">
        {#if params.type === "loading"}
            <span class="mt-0.5 animate-spin inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full"></span>
        {/if}
        <div class="flex-1 min-w-0">
            {#if params.title}
                <h3 class="font-bold text-sm leading-tight">{params.title}</h3>
            {/if}
            {#if params.description}
                <div class="text-xs opacity-90 mt-0.5">{params.description}</div>
            {/if}
        </div>
        {#if typeof params.dismiss === "string"}
            <button
                type="button"
                onclick={dismiss}
                class="shrink-0 self-center px-2.5 py-1 rounded text-xs font-semibold bg-white/15 hover:bg-white/25 transition-colors"
            >
                {params.dismiss}
            </button>
        {:else if params.dismiss}
            {@render params.dismiss(params)}
        {:else}
            <button
                type="button"
                onclick={dismiss}
                aria-label="Dismiss"
                class="shrink-0 text-white/70 hover:text-white transition-colors"
            >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        {/if}
    </div>
    {#if Number.isFinite(params.duration)}
        <div
            class="toast-bar {paused ? "is-paused" : ""} absolute bottom-0 left-0 h-1 bg-white/30"
            style="animation-duration: {params.duration}ms"
            onanimationend={dismiss}
        ></div>
    {/if}
</div>

<style>
    .toast-bar {
        animation-name: toast-shrink;
        animation-timing-function: linear;
        animation-fill-mode: forwards;
    }
    .toast-bar.is-paused {
        animation-play-state: paused;
    }
    @keyframes toast-shrink {
        from {
            width: 100%;
        }
        to {
            width: 0%;
        }
    }
</style>
