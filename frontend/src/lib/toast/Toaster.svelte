<script lang="ts">
    import { flip } from "svelte/animate";
    import { blur, fly, type TransitionConfig } from "svelte/transition";

    import { toast } from "@/lib/toast/toast.svelte";
    import ToastItem from "@/lib/toast/ToastItem.svelte";

    let {
        position = "bottom-right",
        pauseOnInteraction = true,
        pauseOnPageIdle = false,
    }: {
        position?: "top-left" | "top-right" | "top-center" | "bottom-left" | "bottom-right" | "bottom-center";
        pauseOnInteraction?: boolean;
        pauseOnPageIdle?: boolean;
    } = $props();

    // Hovering the stack (or the tab losing focus) pauses all toasts. The container is
    // pointer-events-none so it never blocks clicks to page content, but it still receives
    // pointerenter/leave when the pointer enters/leaves a toast child.
    let paused = $state(false);
    function onPointerEnter() {
        if (pauseOnInteraction) paused = true;
    }
    function onPointerLeave() {
        if (pauseOnInteraction) paused = false;
    }
    function onWindowFocus() {
        if (pauseOnPageIdle) paused = false;
    }
    function onWindowBlur() {
        if (pauseOnPageIdle) paused = true;
    }

    const positionClass: Record<string, string> = {
        "top-left": "top-4 left-4 flex-col",
        "top-right": "top-4 right-4 flex-col",
        "top-center": "top-4 left-1/2 -translate-x-1/2 flex-col",
        "bottom-left": "bottom-4 left-4 flex-col-reverse",
        "bottom-right": "bottom-4 right-4 flex-col-reverse",
        "bottom-center": "bottom-4 left-1/2 -translate-x-1/2 flex-col-reverse",
    };

    let toasts = $derived(toast.toasts);

    // Out transition that takes the leaving node out of flow so the remaining toasts can flip into
    // place immediately. Using position:fixed with viewport coordinates keeps the exiting toast
    // visually pinned where it was, independent of the container (which is bottom-anchored and
    // shrinks as toasts leave, so position:relative/absolute would drift it downward).
    function exitToast(node: HTMLElement): TransitionConfig {
        const rect = node.getBoundingClientRect();
        node.style.position = "fixed";
        node.style.top = `${rect.top}px`;
        node.style.left = `${rect.left}px`;
        node.style.width = `${rect.width}px`;
        node.style.margin = "0";
        return { duration: 200, css: t => `opacity: ${t}; transform: scale(${0.92 + 0.08 * t})` };
    }
</script>

<svelte:window onfocus={onWindowFocus} onblur={onWindowBlur} />

{#if toasts.length > 0}
    <div
        id="toaster"
        aria-live="polite"
        role="region"
        onpointerenter={onPointerEnter}
        onpointerleave={onPointerLeave}
        class="fixed z-9000 flex gap-2 w-fit pointer-events-none {positionClass[position]}"
    >
        {#each toasts as t, i (t.id)}
            <div
                style:z-index={9100 - i}
                animate:flip={{ duration: 200 }}
                in:fly={{ y: 16, duration: 200 }}
                out:exitToast
            >
                <ToastItem params={t} {paused} />
            </div>
        {/each}
    </div>
{/if}
