<script lang="ts">
    import type { Snippet } from "svelte";
    import type { ClassValue } from "svelte/elements";

    interface Props {
        tooltipText: string;
        children: Snippet;
        class?: ClassValue;
        position: "top" | "bottom" | "left" | "right";
    }

    let { tooltipText, children, class: cl, position }: Props = $props();

    const tooltipStyle = $derived.by(() => {
        switch (position) {
            case "top":
                return {
                    container: "origin-bottom [position-area:top_center] mb-2",
                    arrow: "top-full left-1/2 -translate-x-1/2 border-t-primary",
                };
            case "bottom":
                return {
                    container: "origin-top [position-area:bottom_center] mt-2",
                    arrow: "bottom-full left-1/2 -translate-x-1/2 border-b-primary",
                };
            case "left":
                return {
                    container: "origin-right [position-area:left_center] mr-1",
                    arrow: "left-full top-1/2 -translate-y-1/2 border-l-primary",
                };
            case "right":
                return {
                    container: "origin-left [position-area:right_center] ml-1",
                    arrow: "right-full top-1/2 -translate-y-1/2 border-r-primary",
                };
        }
    });
</script>

<div class="group/tooltip [anchor-scope:--tooltip] [anchor-name:--tooltip] {cl}">
    <div
        class="scale-0 group-hover/tooltip:scale-100 fixed [position-anchor:--tooltip] bg-primary text-on-primary rounded-xs px-3 py-1.5 select-text max-w-72 {tooltipStyle.container}"
    >
        <div class="fixed border-4 border-transparent {tooltipStyle.arrow}"></div>
        {tooltipText}
    </div>

    {@render children()}
</div>
