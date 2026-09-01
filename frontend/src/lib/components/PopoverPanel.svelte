<script lang="ts">
    import type { Snippet } from "svelte";
    import type { ClassValue, HTMLAttributes } from "svelte/elements";
    import { scale } from "svelte/transition";

    type Props = HTMLAttributes<HTMLDivElement> & {
        open: boolean;
        source?: HTMLElement | undefined;
        onDismiss?: () => void;
        class?: ClassValue;
        children?: Snippet;
    };

    let { open, source = undefined, onDismiss, class: extraClasses, children, ...rest }: Props = $props();

    let panelEl: HTMLDivElement | undefined = $state();
    // The source the popover was last shown with, so a late-bound anchor (e.g. an input rendered after `open` flipped) re-tethers the panel
    let anchoredSource: HTMLElement | undefined = undefined;

    // Whether a node belongs to this widget (the panel itself or its trigger area)
    function within(node: Node | null | undefined): boolean {
        if (!node) return false;
        return (panelEl?.contains(node) ?? false) || (source?.contains(node) ?? false);
    }

    // Drive the native popover from the `open` prop; the :popover-open guards avoid InvalidStateError on redundant show/hide calls
    $effect(() => {
        const el = panelEl;
        if (!el) return;
        if (open) {
            if (!el.matches(":popover-open") || source !== anchoredSource) {
                anchoredSource = source;
                if (el.matches(":popover-open")) el.hidePopover();
                el.showPopover(source ? { source } : undefined);
            }
        } else if (el.matches(":popover-open")) {
            el.hidePopover();
        }
    });

    // Safety net for closes we didn't initiate. The :popover-open check ignores the transient "closed" toggle queued by the re-anchor hide/show above, since by dispatch time the popover is open again.
    $effect(() => {
        const el = panelEl;
        if (!el) return;
        const onToggle = (e: ToggleEvent) => {
            if (e.newState === "closed" && !el.matches(":popover-open")) onDismiss?.();
        };
        el.addEventListener("toggle", onToggle);
        return () => el.removeEventListener("toggle", onToggle);
    });

    // Dismissal, active only while open: Esc, pointer-down outside the widget, or focus moving out of it. Manual popovers have no native light dismiss (auto's would close the panel on every click in the trigger area, fighting the open-on-focus combobox flow), so all three live here.
    $effect(() => {
        if (!open) return;
        const onKeydown = (e: KeyboardEvent) => {
            if (e.key === "Escape") onDismiss?.();
        };
        const onPointerDown = (e: PointerEvent) => {
            if (!within(e.target as Node | null)) onDismiss?.();
        };
        const onFocusOut = (e: FocusEvent) => {
            if (e.relatedTarget instanceof Node && !within(e.relatedTarget)) onDismiss?.();
        };
        document.addEventListener("keydown", onKeydown);
        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("focusout", onFocusOut);
        return () => {
            document.removeEventListener("keydown", onKeydown);
            document.removeEventListener("pointerdown", onPointerDown, true);
            document.removeEventListener("focusout", onFocusOut);
        };
    });
</script>

<!-- : Top-layer popover implicitly anchored to `source` via showPopover({source}); width tracks the trigger, position-try flips it at the viewport edge -->
{#if open}
    <div
        bind:this={panelEl}
        popover="manual"
        class="m-0 p-0 empty:hidden [position-area:bottom_center] w-[anchor-size(width)] [position-try-order:most-height] [position-try-fallbacks:top_center,flip-block] {extraClasses}"
        transition:scale={{ start: 0.8 }}
        {...rest}
    >
        {@render children?.()}
    </div>
{/if}
